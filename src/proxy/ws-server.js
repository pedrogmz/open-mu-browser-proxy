const http = require("http");
const https = require("https");
const { WebSocketServer, WebSocket } = require("ws");
const PacketParser = require("./packet-parser");
const PacketRewriter = require("./packet-rewriter");
const { createTcpConnection } = require("./tcp-client");
const { SimpleModulusSession } = require("./simple-modulus");

// ConnectionInfo carries the address the client must reconnect to. "auto"
// mirrors the host/port the browser used, so LAN clients are sent back to the
// same address instead of a hardcoded localhost. X-Forwarded-* is honoured so
// this also works behind nginx.
function firstHeader(value) {
  return String(value || "")
    .split(",")[0]
    .trim();
}

// The web server normalises X-Real-IP / X-Forwarded-For before forwarding an
// upgrade. Behind nginx every socket comes from 127.0.0.1, so the session key
// must use the real client address or players would collide.
function clientAddress(req) {
  const realIp = firstHeader(req.headers["x-real-ip"]);
  const cfIp = firstHeader(req.headers["cf-connecting-ip"]);
  const forwarded = firstHeader(req.headers["x-forwarded-for"]);
  return realIp || cfIp || forwarded || req.socket.remoteAddress;
}

function resolvePublicTarget(req, proxyPublicHost, proxyPublicPort) {
  const forwardedHost = firstHeader(req.headers["x-forwarded-host"]);
  const forwardedProto = firstHeader(
    req.headers["x-forwarded-proto"],
  ).toLowerCase();
  const forwardedPort = firstHeader(req.headers["x-forwarded-port"]);
  const hostHeader = (forwardedHost || req.headers.host || "").trim();
  const portMatch = /:(\d+)$/.exec(hostHeader);
  const headerHost = portMatch
    ? hostHeader.slice(0, portMatch.index)
    : hostHeader;
  const headerPort = portMatch
    ? parseInt(portMatch[1], 10)
    : forwardedPort
      ? parseInt(forwardedPort, 10)
      : forwardedProto === "https" || req.socket.encrypted
        ? 443
        : 80;

  return {
    host:
      !proxyPublicHost || proxyPublicHost === "auto"
        ? headerHost || "127.0.0.1"
        : proxyPublicHost,
    port:
      !proxyPublicPort || proxyPublicPort === "auto"
        ? headerPort
        : proxyPublicPort,
  };
}

// How long a server may take to greet before the WebSocket is refused.
const GREETING_TIMEOUT_MS = 5000;

// "45901-45906,55901" -> the set of those ports.
function parsePortList(list) {
  const ports = new Set();
  for (const part of String(list || "").split(",")) {
    const [first, last] = part.split("-").map((value) => parseInt(value, 10));
    if (!Number.isInteger(first)) continue;
    const end = Number.isInteger(last) ? last : first;
    for (let port = first; port <= end && port <= 65535; port++) {
      ports.add(port);
    }
  }
  return ports;
}

function createProxyServer(config) {
  const {
    wsPort,
    wsHost,
    connectHost,
    connectPort,
    gameHost,
    proxyPublicHost,
    proxyPublicPort,
    tls,
    gamePorts = process.env.MU_GAME_PORTS || "45901-45906,55901-55906",
  } = config;

  // ConnectionInfo (F4 03) redirects are stored per client IP so the next
  // WebSocket connection from that IP routes to the correct game server port
  const sessionTargets = new Map();

  // Game server ports a client may ask for in its WebSocket URL (?port=),
  // which is how the in-game auto-reconnect gets back to its game server
  // without going through the connect server: the configured ones
  // (MU_GAME_PORTS), so a reconnect works after a proxy restart too, and any
  // a ConnectionInfo named. Only these: the URL must not open the proxy to any
  // port on the game host.
  const knownGamePorts = parsePortList(gamePorts);

  // Where a new WebSocket connection goes: the game server its URL names, else
  // the redirect stored for its address, else the connect server.
  function resolveTarget(req, sessionKey, tag) {
    let requestedPort = NaN;
    try {
      requestedPort = parseInt(
        new URL(req.url || "/", "http://proxy").searchParams.get("port"),
        10,
      );
    } catch {
      // A malformed URL names no port.
    }

    if (knownGamePorts.has(requestedPort)) {
      // A redirect stored for this address belongs to this very connection.
      sessionTargets.delete(sessionKey);
      console.log(
        `[WS:${tag}] Routing to Game Server (requested): ${gameHost}:${requestedPort}`,
      );
      return { host: gameHost, port: requestedPort };
    }

    if (sessionTargets.has(sessionKey)) {
      const target = sessionTargets.get(sessionKey);
      sessionTargets.delete(sessionKey);
      console.log(
        `[WS:${tag}] Routing to Game Server (redirect): ${target.host}:${target.port}`,
      );
      return target;
    }

    console.log(
      `[WS:${tag}] Routing to Connect Server: ${connectHost}:${connectPort}`,
    );
    return { host: connectHost, port: connectPort };
  }

  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
  });

  // Plain HTTP requests on the WS port are a configuration mistake; keep the
  // response explicit instead of leaving the socket hanging.
  const rejectPlainHttp = (req, res) => {
    res.writeHead(426, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("WebSocket upgrade required");
  };

  const httpServer = tls
    ? https.createServer({ key: tls.key, cert: tls.cert }, rejectPlainHttp)
    : http.createServer(rejectPlainHttp);

  let connectionId = 0;

  // The WebSocket opens only once the server behind it greeted: a client sees a
  // server that is down as a connection that failed, not as one that opened and
  // closed again (the auto-reconnect takes an open connection for the server
  // being back). A connect alone proves nothing: Docker's published ports
  // accept a TCP connection while nothing listens in the container. Both the
  // connect server and the game servers speak first.
  httpServer.on("upgrade", (req, socket, head) => {
    const id = ++connectionId;
    const tag = `conn#${id}`;
    const sessionKey = clientAddress(req);
    console.log(`[WS:${tag}] New connection from ${sessionKey} (${req.url})`);

    const target = resolveTarget(req, sessionKey, tag);
    const tcp = createTcpConnection(target.host, target.port, tag);

    let settled = false;
    const greetingTimer = setTimeout(() => refuse(), GREETING_TIMEOUT_MS);
    const refuse = () => {
      if (settled) return;
      settled = true;
      clearTimeout(greetingTimer);
      tcp.destroy();
      if (!socket.destroyed) {
        socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
      }
    };
    // The browser gave up waiting, or the server is unreachable.
    socket.once("close", refuse);
    tcp.once("error", refuse);
    tcp.once("close", refuse);
    tcp.once("data", (greeting) => {
      if (settled) return;
      settled = true;
      clearTimeout(greetingTimer);
      // Back in the stream for the connection's own listener.
      tcp.pause();
      tcp.unshift(greeting);
      socket.removeListener("close", refuse);
      tcp.removeListener("error", refuse);
      tcp.removeListener("close", refuse);
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req, { tag, sessionKey, target, tcp });
      });
    });
  });

  httpServer.on("error", (err) => {
    console.error(`[WS] Server error: ${err.message}`);
  });

  httpServer.listen(wsPort, wsHost, () => {
    const scheme = tls ? "wss" : "ws";
    console.log(`[WS] Proxy listening on ${scheme}://${wsHost}:${wsPort}`);
    if (tls) {
      console.log(`[WS] TLS enabled (cert: ${tls.certFile})`);
    }
  });

  wss.on("connection", (ws, req, context) => {
    const { tag, sessionKey, target, tcp } = context;

    // Keep Cloudflare/nginx from closing an idle WebSocket. Browsers answer
    // ping frames automatically; Cloudflare's idle timeout is ~100 seconds.
    const keepAlive = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }, 30000);

    const isGameServer = target.port !== connectPort;
    const smSession = isGameServer ? new SimpleModulusSession() : null;

    const publicTarget = resolvePublicTarget(
      req,
      proxyPublicHost,
      proxyPublicPort,
    );
    const rewriter = new PacketRewriter(
      publicTarget.host,
      publicTarget.port,
      gameHost,
    );
    const serverParser = new PacketParser(`${tag}:server`);

    let wsAlive = true;
    // Connected before the upgrade; what the server sent meanwhile waits in
    // the paused socket until the data listener below takes it.
    let tcpAlive = !tcp.destroyed;

    tcp.on("data", (data) => {
      if (!wsAlive) return;
      serverParser.feed(data);
    });
    tcp.resume();

    serverParser.on("packet", (packet) => {
      if (!wsAlive) return;

      if (isGameServer && (packet[0] === 0xc3 || packet[0] === 0xc4)) {
        try {
          packet = smSession.decryptServerPacket(packet);
        } catch (err) {
          console.error(`[${tag}] Failed to decrypt server packet:`, err.message);
        }
      }

      console.log(`[${tag} S->C] len=${packet.length} hex=${packet.toString("hex")}`);

      const result = rewriter.processServerPacket(packet);

      if (result.rewritten && result.gameServerTarget) {
        console.log(
          `[${tag}] Game server redirect: ${result.gameServerTarget.host}:${result.gameServerTarget.port}`,
        );
        sessionTargets.set(sessionKey, result.gameServerTarget);
        knownGamePorts.add(result.gameServerTarget.port);
      }

      try {
        ws.send(result.packet);
      } catch (err) {
        console.error(`[WS:${tag}] Send error: ${err.message}`);
      }
    });

    ws.on("message", (data) => {
      if (!tcpAlive) return;
      let buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      console.log(`[${tag} C->S] len=${buf.length} hex=${buf.toString("hex")}`);
      if (isGameServer) {
        try {
          buf = smSession.encryptClientPacket(buf);
        } catch (err) {
          console.error(`[${tag}] Failed to encrypt client packet:`, err.message);
        }
      }
      tcp.write(buf);
    });

    ws.on("close", (code) => {
      clearInterval(keepAlive);
      wsAlive = false;
      console.log(`[WS:${tag}] Closed (code=${code})`);
      if (tcpAlive) {
        tcp.destroy();
        tcpAlive = false;
      }
    });

    ws.on("error", (err) => {
      clearInterval(keepAlive);
      console.error(`[WS:${tag}] Error: ${err.message}`);
      wsAlive = false;
      if (tcpAlive) {
        tcp.destroy();
        tcpAlive = false;
      }
    });

    tcp.on("close", () => {
      tcpAlive = false;
      if (wsAlive) {
        console.log(`[${tag}] TCP closed, closing WS`);
        ws.close();
        wsAlive = false;
      }
    });

    tcp.on("error", (err) => {
      console.error(`[TCP:${tag}] Error: ${err.message}`);
      tcpAlive = false;
      if (wsAlive) {
        ws.close();
        wsAlive = false;
      }
    });
  });

  wss.on("error", (err) => {
    console.error(`[WS] Server error: ${err.message}`);
  });

  return wss;
}

module.exports = { createProxyServer };
