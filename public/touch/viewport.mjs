// Keeps the game as large as what the player can see. A phone's bars come and go without the page being told in time,
// so the size is read again some moments after each change.
import { visibleSize } from "./logic.mjs";

const SETTLE_MS = [0, 300, 1000];

function isTyping() {
  const focused = document.activeElement;
  return Boolean(focused && focused.closest("#touch-layer") && focused.matches("input:not([type=range])"));
}

// onSize({ width, height }) runs at the start and after each change.
export function watchViewport(onSize) {
  const root = document.documentElement;
  const canvas = document.getElementById("canvas");
  let current = { width: 0, height: 0 };
  let timers = [];

  const measure = () => {
    // The on-screen keyboard also shrinks the view: the game keeps its size under it.
    if (isTyping()) return;
    window.scrollTo(0, 0);
    const size = visibleSize(window.visualViewport, { width: window.innerWidth, height: window.innerHeight });
    if (size.width !== current.width || size.height !== current.height) {
      current = size;
      root.style.setProperty("--view-width", `${size.width}px`);
      root.style.setProperty("--view-height", `${size.height}px`);
      onSize(size);
    }
    // SDL reads the canvas's size only when the window says it was resized.
    const box = canvas.getBoundingClientRect();
    const stale = Math.abs(canvas.width - box.width) > 1 || Math.abs(canvas.height - box.height) > 1;
    if (stale) window.dispatchEvent(new Event("resize"));
  };

  const settle = (event) => {
    if (event && !event.isTrusted) return; // our own, from measure()
    timers.forEach((timer) => window.clearTimeout(timer));
    timers = SETTLE_MS.map((delay) => window.setTimeout(measure, delay));
  };

  for (const type of ["resize", "orientationchange", "pageshow", "focusout"]) window.addEventListener(type, settle);
  for (const type of ["fullscreenchange", "visibilitychange"]) document.addEventListener(type, settle);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", settle);
    window.visualViewport.addEventListener("scroll", settle);
  }
  measure();
  settle();
}
