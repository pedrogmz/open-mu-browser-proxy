import { element } from "./dom.mjs";
import { readStick } from "./logic.mjs";

const RADIUS = 48;

// The walking stick: a finger anywhere in its area starts it. Floating, it comes to the finger; fixed, it stays.
export class Stick {
  constructor(onWalk) {
    this.onWalk = onWalk;
    this.floating = true;
    this.size = 1;
    this.pointer = null;
    this.centre = { x: 0, y: 0 };
    this.base = element("div", { class: "stick-base" });
    this.knob = element("div", { class: "stick-knob" });
    this.node = element(
      "div",
      {
        class: "stick",
        onpointerdown: (event) => this.start(event),
        onpointermove: (event) => this.move(event),
        onpointerup: (event) => this.end(event),
        onpointercancel: (event) => this.end(event),
        onlostpointercapture: (event) => this.end(event),
      },
      this.base,
      this.knob,
    );
    this.rest();
  }

  rest() {
    this.node.style.removeProperty("--stick-x");
    this.node.style.removeProperty("--stick-y");
    this.place({ x: 0, y: 0 });
  }

  place(knob) {
    this.knob.style.translate = `${knob.x}px ${knob.y}px`;
  }

  start(event) {
    event.preventDefault();
    if (this.pointer !== null) return;
    this.pointer = event.pointerId;
    this.node.setPointerCapture(event.pointerId);
    const area = this.node.getBoundingClientRect();
    if (this.floating) {
      const margin = 66 * this.size;
      const x = Math.max(margin, Math.min(area.width - margin, event.clientX - area.left));
      const y = Math.max(margin, Math.min(area.height - margin, event.clientY - area.top));
      this.node.style.setProperty("--stick-x", `${x}px`);
      this.node.style.setProperty("--stick-y", `${y}px`);
    }
    const base = this.base.getBoundingClientRect();
    this.centre = { x: base.left + base.width / 2, y: base.top + base.height / 2 };
    this.move(event);
  }

  move(event) {
    if (event.pointerId !== this.pointer) return;
    const { knob, forward, strafe } = readStick(
      event.clientX - this.centre.x,
      event.clientY - this.centre.y,
      RADIUS * this.size,
    );
    this.place(knob);
    this.onWalk(forward, strafe);
  }

  end(event) {
    if (event.pointerId === this.pointer) this.release();
  }

  release() {
    if (this.pointer === null) return;
    this.pointer = null;
    this.rest();
    this.onWalk(0, 0);
  }
}
