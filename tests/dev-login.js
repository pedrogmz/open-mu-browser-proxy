// Opens the client in headless Chromium, logs in and enters the world, then keeps
// the browser running so other CDP scripts (port 9222) can carry on in game.
//
//   node tests/dev-login.js [--user test400] [--password test400] [--character 0]
//                           [--server 0] [--url http://localhost:8085] [--exit]
//
// The login itself is the page's own helper, window.muDev.login (public/index.html).
// Defaults to the test account test400; see "Test accounts" in README.md before using
// another one. --exit closes the browser after the screenshot instead of waiting.
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { browserPath, launchArgs } = require('./browser');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

const options = {
  url: arg('url', 'http://localhost:8085'),
  user: arg('user', process.env.MU_DEV_USER || 'test400'),
  password: arg('password', process.env.MU_DEV_PASSWORD || 'test400'),
  character: Number(arg('character', 0)),
  server: Number(arg('server', 0)),
  screenshot: arg('screenshot', path.join(require('os').tmpdir(), 'mu-dev-login.png')),
  exit: process.argv.includes('--exit'),
};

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
  const browser = spawn(browserPath, launchArgs(['--window-size=1280,900']), { stdio: 'ignore' });
  const ws = new WebSocket(await pageWsUrl());
  await new Promise(resolve => ws.addEventListener('open', resolve));

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map(a => (a.value !== undefined ? a.value : a.description)).join(' ');
      if (/\[muDev\]|Login Scene init success|muDev\.login/.test(text)) console.log('[page]', text);
    }
  });
  const send = (method, params = {}) =>
    new Promise(resolve => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Runtime.enable');
  await send('Page.enable');
  console.log(`Opening ${options.url} (the client needs ~45 s to reach login under SwiftShader)...`);
  await send('Page.navigate', { url: options.url });

  for (let i = 0; i < 60; i++) {
    const r = await send('Runtime.evaluate', { expression: 'typeof window.muDev', returnByValue: true });
    if (r.result?.result?.value === 'object') break;
    await sleep(500);
  }

  const login = { user: options.user, password: options.password, server: options.server, character: options.character };
  const result = await send('Runtime.evaluate', {
    expression: `window.muDev.login(${JSON.stringify(login)})`,
    awaitPromise: true,
    returnByValue: true,
  });
  const failure = result.result?.exceptionDetails;
  if (failure) {
    console.error('Login failed:', failure.exception?.description || failure.text);
  } else {
    console.log(`In world as ${options.user}, character slot ${options.character} (protocol state ${result.result?.result?.value}).`);
  }

  await sleep(3000);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result?.data) {
    fs.writeFileSync(options.screenshot, Buffer.from(shot.result.data, 'base64'));
    console.log('Screenshot:', options.screenshot);
  }

  if (options.exit || failure) {
    browser.kill();
    process.exit(failure ? 1 : 0);
  }
  console.log('Browser left running with CDP on port 9222; Ctrl+C (or kill this process) to close it.');
  ws.close();
  process.on('SIGINT', () => browser.kill());
  process.on('SIGTERM', () => browser.kill());
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
