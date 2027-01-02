// Getting rid of the browser's bars, which leave a phone on its side too little height to play: full screen where the
// browser has it, the installed app (app.webmanifest) where it does not, as on an iPhone.
import { element, picture, show } from "./dom.mjs";

const canFullscreen = () => Boolean(document.fullscreenEnabled);
const isInstalled = () =>
  navigator.standalone === true || ["fullscreen", "standalone"].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);

export const hasBrowserBars = () => !document.fullscreenElement && !isInstalled();
export const canHideBars = () => canFullscreen() && hasBrowserBars();

// Turned to landscape where that can be asked for. Needs a tap.
export async function enterFullscreen() {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
  } catch (error) {
    console.warn("[touch] full screen", error);
    return;
  }
  try {
    await screen.orientation.lock("landscape");
  } catch {
    // Firefox and tablets may refuse: the player turns the phone.
  }
}

export async function toggleFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await enterFullscreen();
}

// Chrome offers the installation once, early: kept until the player asks for it.
let installOffer = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installOffer = event;
});
window.addEventListener("appinstalled", () => {
  installOffer = null;
});

// Asked before the login, once per visit.
export class FullscreenGate {
  constructor() {
    this.answered = false;
    const button = (title, className, action) =>
      element("button", { type: "button", class: className, onclick: () => this.answer(action) }, title);
    this.install = button("Instalar como app", "gate-button", () => installOffer && installOffer.prompt());
    this.node = element(
      "section",
      { class: "gate", role: "dialog", "aria-label": "Pantalla completa", hidden: "" },
      picture("../../kryon-logo", "gate-logo"),
      canFullscreen()
        ? button("Jugar en pantalla completa", "gate-button is-main", enterFullscreen)
        : element("p", { class: "gate-text" }, "Para jugar sin las barras del navegador, toca Compartir y luego «Agregar a inicio»."),
      this.install,
      button("Seguir en el navegador", "gate-button is-plain", () => {}),
    );
  }

  answer(action) {
    this.answered = true;
    show(this.node, false);
    action();
  }

  // Returns whether it is on screen.
  update(wanted) {
    const open = wanted && !this.answered && hasBrowserBars();
    show(this.install, installOffer !== null);
    show(this.node, open);
    return open;
  }
}

// Covers the page while a phone is held upright; touch.css shows it. Full screen also turns the page where the
// browser lets it, for a phone whose rotation is locked.
export function turnNotice() {
  return element(
    "section",
    { id: "turn-phone", role: "alert" },
    element("span", { class: "turn-picture" }),
    element("h2", {}, "Gira el teléfono para jugar"),
    element("p", {}, "KryonMU se juega en horizontal. Si la pantalla no gira, activa la rotación automática."),
    canFullscreen() ? element("button", { type: "button", onclick: enterFullscreen }, "Girar en pantalla completa") : null,
  );
}
