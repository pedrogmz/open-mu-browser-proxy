// Screenshot tour of the client's UI, to compare a theme before and after a change (a new MuMain,
// a moved Kryon base snapshot, a handmade fix): opens the client headless, captures the server
// list, logs in, then opens each main window with its hotkey, captures it and closes it again.
//
//   node tests/theme-tour.js --user testgm --password 123456 [--character 0] [--server 0]
//                            [--url http://localhost:8085] [--size 1920x1032] [--out <folder>]
//                            [--only C,I,G]
//
// The PNGs land in --out (default: theme-tour-<date-time> in the OS temp folder), named
// NN-<window>.png so two tours compare file by file. Uses the page's own window.muDev.login, like
// dev-login.js; see "Test accounts" in README.md before using another account. One CDP script at a
// time: it talks to the browser on port 9222.

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { browserPath, launchArgs } = require('./browser');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const options = {
  url: arg('url', 'http://localhost:8085'),
  user: arg('user', 'test400'),
  password: arg('password', 'test400'),
  character: Number(arg('character', 0)),
  server: Number(arg('server', 0)),
  size: arg('size', '1920x1032'),
  out: arg('out', path.join(os.tmpdir(), `theme-tour-${stamp}`)),
  only: arg('only', ''),
};

// Hotkey -> window (UI/HUD/HotKey.cpp). Each is opened alone, captured and toggled shut.
const WINDOWS = [
  ['C', 'character'],
  ['I', 'inventory'],
  ['T', 'quest'],
  ['P', 'party'],
  ['G', 'guild'],
  ['F', 'friends'],
  ['U', 'window-menu'],
  ['D', 'commands'],
  ['M', 'move-map'],
  ['Z', 'mu-helper'],
];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function pageWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await new Promise((resolve, reject) => {
        http
          .get('http://127.0.0.1:9222/json/list', res => {
            let body = '';
            res.on('data', chunk => (body += chunk));
            res.on('end', () => resolve(JSON.parse(body)));
          })
          .on('error', reject);
      });
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) {
      // the browser is still starting
    }
    await sleep(500);
  }
  throw new Error('no CDP page on port 9222');
}

async function main() {
  const [width, height] = options.size.split('x').map(Number);
  fs.mkdirSync(options.out, { recursive: true });
  const browser = spawn(browserPath, launchArgs([`--window-size=${width},${height}`]), { stdio: 'ignore' });
  const ws = new WebSocket(await pageWsUrl());
  await new Promise(resolve => ws.addEventListener('open', resolve));

  let nextId = 1;
  let loginSceneReady = false;
  const pending = new Map();
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.consoleAPICalled' && JSON.stringify(msg.params.args).includes('Login Scene init success')) {
      loginSceneReady = true;
    }
  });
  const send = (method, params = {}) =>
    new Promise(resolve => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  let shots = 0;
  const capture = async name => {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(options.out, `${String(shots++).padStart(2, '0')}-${name}.png`);
    fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
    console.log('  ' + path.basename(file));
  };
  const press = async key => {
    const code = key.toUpperCase().charCodeAt(0);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: key.toLowerCase(), code: `Key${key}`, text: key.toLowerCase(), windowsVirtualKeyCode: code });
    await sleep(80);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: key.toLowerCase(), code: `Key${key}`, windowsVirtualKeyCode: code });
  };

  try {
    await send('Runtime.enable');
    await send('Page.enable');
    console.log(`Opening ${options.url} at ${options.size}; screenshots in ${options.out}`);
    await send('Page.navigate', { url: options.url });
    for (let i = 0; i < 240 && !loginSceneReady; i++) await sleep(500);
    await sleep(3000);
    await capture('server-list');

    const login = { user: options.user, password: options.password, server: options.server, character: options.character };
    const result = await send('Runtime.evaluate', {
      expression: `window.muDev.login(${JSON.stringify(login)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.result?.exceptionDetails) {
      throw new Error('login failed: ' + (result.result.exceptionDetails.exception?.description || result.result.exceptionDetails.text));
    }
    await sleep(4000);
    await capture('world');

    const only = options.only ? options.only.toUpperCase().split(',') : null;
    for (const [key, name] of WINDOWS) {
      if (only && !only.includes(key)) continue;
      await press(key);
      await sleep(3000); // docked windows slide in: wait for the end of the animation
      await capture(name);
      await press(key);
      await sleep(800);
    }
    console.log(`Done: ${shots} screenshots in ${options.out}`);
  } finally {
    ws.close();
    browser.kill();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
