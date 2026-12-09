// Shared headless-browser settings for the E2E scripts.
//
// On Windows the scripts use the installed Edge with D3D11. On Linux (for
// example the Claude Code container) they use Chromium with SwiftShader, which
// exposes a WebGPU adapter without a real GPU. Override the binary with
// BROWSER_PATH and, if needed, extra flags with BROWSER_FLAGS (space separated).
const os = require('os');

const isWindows = os.platform() === 'win32';

const browserPath =
  process.env.BROWSER_PATH ||
  (isWindows
    ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    : '/usr/bin/chromium');

const gpuFlags = isWindows
  ? ['--enable-unsafe-webgpu', '--use-gl=angle', '--use-angle=d3d11']
  : [
      '--enable-unsafe-webgpu',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      // Without Vulkan, Dawn (Vulkan SwiftShader) and the compositor (GL ANGLE)
      // share no SharedImage backing: the first frame presented to a WebGPU
      // canvas fails ("Could not find SharedImageBackingFactory") and every
      // device of the page is lost.
      '--enable-features=Vulkan',
      '--use-vulkan=swiftshader',
    ];

const extraFlags = (process.env.BROWSER_FLAGS || '').split(' ').filter(Boolean);

function launchArgs(extra = []) {
  return [
    '--headless=new',
    '--remote-debugging-port=9222',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    ...gpuFlags,
    ...extraFlags,
    ...extra,
    'about:blank',
  ];
}

module.exports = { browserPath, launchArgs };
