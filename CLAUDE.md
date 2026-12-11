@AGENTS.md

# Entorno de desarrollo (contenedor Claude Code)

El stack de desarrollo esta en la red Docker `kryonmu-dev`; no hay socket de
Docker. Los servicios se resuelven por nombre:

- `proxy:8085` — cliente WASM + `/ws` (health en `/healthz`).
- `openmu:8080` — panel de administracion.
- `openmu:44405` — connect server; `openmu:55901-55906` y `45901-45906` — game servers.
- `postgres:5432` — base de datos `openmu` (credenciales en el recurso
  `open-mu:dev` de Coolify, no en este repo).

El cliente se abre en `http://localhost:8085` gracias a
`FORWARD_PORTS=8085=proxy:8085`; WebGPU solo existe en localhost o HTTPS, asi
que no uses `http://proxy:8085` para el navegador.

## Tests

```sh
npm test                       # tests de Node, sin navegador
node tests/test-browser.js     # E2E con Chromium headless
```

Los scripts E2E usan `tests/browser.js`: Edge/D3D11 en Windows, Chromium +
SwiftShader en Linux (WebGPU sin GPU), con `BROWSER_PATH`/`BROWSER_FLAGS` como
override. Hablan con el navegador por CDP en el puerto 9222, asi que ejecuta uno
cada vez. Cuenta de prueba: `test400` / `test400`. Para entrar al juego:
`node tests/dev-login.js [--user ... --password ... --character N]` (o
`muDev.login({...})` en la consola de la pagina); detalles en el README.
