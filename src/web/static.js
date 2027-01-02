const fs = require("fs");
const path = require("path");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".data": "application/octet-stream",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

// The Emscripten outputs keep fixed names (Main.data, Main.wasm, Main.js), so
// they cannot be marked immutable. `no-cache` lets the browser keep the body
// but makes it revalidate before every use: an unchanged file costs a 304,
// a rebuilt one is downloaded again. `no-store` would force the full ~775 MB
// download on every load.
const CACHE_CONTROL = "no-cache";

// Data buckets are named after a SHA256 of their bytes
// (scripts/build-data-buckets.js): a given URL never changes content, so the
// browser may reuse it without asking. Everything else, including the bucket
// manifest, keeps revalidating.
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const IMMUTABLE_PATH = /^\/assets\/data-[0-9a-f]{20}\.data$/;

function cacheControlFor(filePath) {
  return IMMUTABLE_PATH.test(filePath) ? IMMUTABLE_CACHE_CONTROL : CACHE_CONTROL;
}

// Strong validator from size + modification time (ms). Rebuilding or copying a
// new client into public/ changes the mtime, which changes the tag.
function computeEtag(stats) {
  return `"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`;
}

// If-None-Match uses weak comparison (RFC 9110 13.1.2): ignore the W/ prefix.
function etagMatches(header, etag) {
  if (header.trim() === "*") {
    return true;
  }
  const bare = etag.replace(/^W\//, "");
  return header
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === bare);
}

function isNotModified(req, stats, etag) {
  const ifNoneMatch = req.headers["if-none-match"];
  if (ifNoneMatch !== undefined) {
    // When both are present If-None-Match wins (RFC 9110 13.2.2).
    return etagMatches(ifNoneMatch, etag);
  }
  const ifModifiedSince = req.headers["if-modified-since"];
  if (ifModifiedSince !== undefined) {
    const since = Date.parse(ifModifiedSince);
    if (Number.isNaN(since)) {
      return false;
    }
    // HTTP dates have one-second resolution.
    return Math.floor(stats.mtimeMs / 1000) <= Math.floor(since / 1000);
  }
  return false;
}

// True when Accept-Encoding lists br without q=0 (RFC 9110 12.5.3). A bare
// "*" is not taken as br: clients that send it rarely mean it.
function acceptsBrotli(req) {
  const header = req.headers["accept-encoding"];
  if (typeof header !== "string") {
    return false;
  }
  return header.split(",").some((part) => {
    const [coding, ...params] = part.trim().toLowerCase().split(";");
    if (coding.trim() !== "br") {
      return false;
    }
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    return !q || Number(q.slice(2)) > 0;
  });
}

// The precompressed copy written by scripts/precompress.js, when there is one
// that is not older than the file itself (a stale copy is ignored).
function brotliVariant(fullPath, stats, callback) {
  fs.stat(`${fullPath}.br`, (err, brStats) => {
    callback(!err && brStats.isFile() && brStats.mtimeMs >= stats.mtimeMs ? brStats : null);
  });
}

function sendError(res, status, message, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(message);
}

// Serves files from publicDir with revalidation headers. The caller sets any
// headers that must appear on every response (COOP/COEP) before calling it;
// they survive on 200, 304 and error responses alike.
function createStaticHandler(publicDir) {
  const root = path.resolve(publicDir);

  return (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendError(res, 405, "Method not allowed", { Allow: "GET, HEAD" });
      return;
    }

    let urlPath;
    try {
      urlPath = decodeURIComponent(req.url.split("?")[0]);
    } catch {
      sendError(res, 400, "Bad request");
      return;
    }

    const filePath = urlPath === "/" ? "/index.html" : urlPath;
    const fullPath = path.join(root, filePath);

    if (fullPath !== root && !fullPath.startsWith(root + path.sep)) {
      sendError(res, 403, "Forbidden");
      return;
    }

    fs.stat(fullPath, (err, stats) => {
      if (err || !stats.isFile()) {
        sendError(res, 404, "Not found");
        return;
      }

      brotliVariant(fullPath, stats, (brStats) => {
        const useBrotli = brStats !== null && acceptsBrotli(req);
        // The compressed body is a different representation, so it gets its
        // own tag; a cached copy of one is never revalidated as the other.
        const etag = useBrotli ? computeEtag(stats).replace(/"$/, '-br"') : computeEtag(stats);
        const validators = {
          "Cache-Control": cacheControlFor(filePath),
          ETag: etag,
          "Last-Modified": stats.mtime.toUTCString(),
        };
        // Caches must key on Accept-Encoding whenever the answer depends on it.
        if (brStats !== null) {
          validators.Vary = "Accept-Encoding";
        }

        if (isNotModified(req, stats, etag)) {
          res.writeHead(304, validators);
          res.end();
          return;
        }

        const headers = {
          ...validators,
          "Content-Type":
            MIME_TYPES[path.extname(fullPath).toLowerCase()] ||
            "application/octet-stream",
          "Content-Length": useBrotli ? brStats.size : stats.size,
        };
        if (useBrotli) {
          headers["Content-Encoding"] = "br";
        }
        res.writeHead(200, headers);

        if (req.method === "HEAD") {
          res.end();
          return;
        }

        const stream = fs.createReadStream(useBrotli ? `${fullPath}.br` : fullPath);
        stream.on("error", () => res.destroy());
        stream.pipe(res);
      });
    });
  };
}

module.exports = {
  createStaticHandler,
  acceptsBrotli,
  computeEtag,
  CACHE_CONTROL,
  IMMUTABLE_CACHE_CONTROL,
};
