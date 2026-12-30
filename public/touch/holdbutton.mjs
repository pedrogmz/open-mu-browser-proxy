import { element } from "./dom.mjs";
import { HOLD_MS } from "./logic.mjs";

// The bar appears once the press is clearly more than a tap.
const BAR_DELAY_MS = 300;

// A button with two meanings: a tap, and a press held for HOLD_MS. Each button follows its own finger, so several
// work at once.
export class HoldButton {
  // actions: down(), up() around any press; tap() after a short one, held() once when the time is up.
  constructor(className, label, actions, ...children) {
    this.actions = actions;
    this.pointer = null;
    this.timer = 0;
    this.bar = element("span", { class: "hold-bar" });
    this.badge = element("span", { class: "auto-badge" }, "AUTO");
    this.node = element(
      "button",
      {
        type: "button",
        class: className,
        "aria-label": label,
        onpointerdown: (event) => this.start(event),
        onpointerup: (event) => this.end(event, true),
        onpointercancel: (event) => this.end(event, false),
        onlostpointercapture: (event) => this.end(event, false),
        onclick: (event) => this.key(event),
      },
      ...children,
      this.badge,
      this.bar,
    );
  }

  start(event) {
    event.preventDefault();
    if (this.pointer !== null) return;
    this.pointer = event.pointerId;
    this.node.setPointerCapture(event.pointerId);
    this.node.classList.add("is-down");
    this.bar.style.animation = `touch-hold ${HOLD_MS - BAR_DELAY_MS}ms linear ${BAR_DELAY_MS}ms both`;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.bar.style.animation = "";
      this.actions.held();
    }, HOLD_MS);
    if (this.actions.down) this.actions.down();
  }

  end(event, inside) {
    if (event.pointerId !== this.pointer) return;
    const short = this.timer !== 0;
    this.release();
    if (short && inside && this.actions.tap) this.actions.tap();
  }

  release() {
    if (this.pointer === null) return;
    this.pointer = null;
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.bar.style.animation = "";
    this.node.classList.remove("is-down");
    if (this.actions.up) this.actions.up();
  }

  // A click without a pointer: Enter or a screen reader.
  key(event) {
    if (event.detail !== 0) return;
    if (this.actions.down) this.actions.down();
    if (this.actions.up) this.actions.up();
    if (this.actions.tap) this.actions.tap();
  }
}
