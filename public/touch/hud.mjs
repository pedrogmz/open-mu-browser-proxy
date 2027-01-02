// The play screen's controls: orbs, map, target, stick, attack and skill buttons, potions and the top buttons.
import { client, paintSkill } from "./client.mjs";
import { element, picture, setText, show, toggle } from "./dom.mjs";
import { canHideBars, enterFullscreen } from "./fullscreen.mjs";
import { HoldButton } from "./holdbutton.mjs";
import { Stick } from "./stick.mjs";

function orb(kind) {
  const fill = element("div", { class: "orb-fill" }, picture(`orb_${kind}`));
  const text = element("span", { class: "orb-text" });
  const node = element("div", { class: "orb" }, picture("orb_frame", "orb-frame"), picture("orb_empty", "orb-empty"), fill, text);
  return { node, fill, text };
}

function updateOrb({ fill, text }, value, maximum) {
  const share = maximum > 0 ? Math.max(0, Math.min(1, value / maximum)) : 0;
  fill.style.setProperty("--share", share.toFixed(3));
  setText(text, String(value));
}

export class Hud {
  // handlers: openPanel(name), togglePotionAuto(kind), toggleHelper().
  constructor(handlers) {
    this.handlers = handlers;
    this.skills = [];
    this.auto = [false, false, false];
    this.life = orb("life");
    this.mana = orb("mana");
    this.map = element("div", { class: "map-box" });
    this.targetName = element("span");
    this.targetFill = element("div", { class: "target-fill" });
    this.target = element("div", { class: "target", hidden: "" }, this.targetName, element("div", { class: "target-bar" }, this.targetFill));
    this.stick = new Stick((forward, strafe) => client.stick(forward, strafe));
    this.buttons = [0, 1, 2].map((index) => this.actionButton(index));
    this.potions = { life: this.potionButton("life", "Poción de vida", "hp"), mana: this.potionButton("mana", "Poción de maná", "mp") };
    this.action = element("button", { type: "button", class: "action", hidden: "", onclick: () => client.interact() });
    this.experience = element("div", { class: "experience" });
    this.node = element(
      "div",
      { class: "hud" },
      element("div", { class: "vitals" }, element("div", { class: "orbs" }, this.life.node, this.mana.node), this.map),
      this.target,
      this.topButtons(),
      this.stick.node,
      element("div", { class: "pad" }, this.potions.life.node, this.potions.mana.node, ...this.buttons.map((button) => button.node)),
      this.action,
      this.experience,
    );
  }

  topButtons() {
    const small = (label, icon, onclick) => element("button", { type: "button", class: "top-button", "aria-label": label, onclick }, picture(icon));
    this.helper = element("button", { type: "button", class: "top-button top-helper", onclick: () => client.helper() }, picture("i_auto"), "Helper");
    this.chat = small("Chat", "i_chat", () => this.handlers.openPanel("chat"));
    this.unread = element("span", { class: "unread", hidden: "" });
    this.chat.append(this.unread);
    this.fullscreen = element(
      "button",
      { type: "button", class: "top-button top-fullscreen", "aria-label": "Pantalla completa", hidden: "", onclick: enterFullscreen },
      element("span", { class: "corners" }),
    );
    return element(
      "div",
      { class: "top-buttons" },
      this.fullscreen,
      this.helper,
      small("Inventario", "bag", () => client.openTopWindow("inventory")),
      this.chat,
      small("Menú", "i_gear", () => this.handlers.openPanel("menu")),
    );
  }

  actionButton(index) {
    const icon = element("span", { class: "skill-icon" });
    const wipe = element("span", { class: "cooldown" });
    const pieces = index === 0 ? [picture("skill_frame", "attack-frame"), icon, wipe] : [icon, wipe];
    const button = new HoldButton(
      index === 0 ? "attack" : `skill skill-${index}`,
      index === 0 ? "Atacar" : `Habilidad ${index}`,
      {
        // A touch on a button that repeats by itself only stops it.
        down: () => {
          button.stopped = this.auto[index];
          if (button.stopped) this.setAuto(index, false);
          else client.hold(index, true);
        },
        up: () => client.hold(index, false),
        held: () => {
          if (!button.stopped) this.setAuto(index, true);
        },
      },
      ...pieces,
    );
    button.icon = icon;
    button.wipe = wipe;
    return button;
  }

  potionButton(kind, label, art) {
    const button = new HoldButton(
      `potion potion-${kind}`,
      label,
      { tap: () => client.drink(kind), held: () => this.handlers.togglePotionAuto(kind) },
      picture(art, "potion-art"),
    );
    button.count = element("span", { class: "potion-count" });
    button.node.append(button.count);
    return button;
  }

  setAuto(index, on) {
    this.auto[index] = on;
    client.auto(index, on);
    toggle(this.buttons[index].node, "is-auto", on);
  }

  stopAutos() {
    this.auto.forEach((on, index) => on && this.setAuto(index, false));
  }

  // Lets go of whatever a finger was on; what repeats by itself goes on.
  release() {
    this.stick.release();
    [...this.buttons, ...Object.values(this.potions)].forEach((button) => button.release());
  }

  setButtons(numbers, skills) {
    numbers.forEach((number, index) => {
      const button = this.buttons[index];
      const skill = skills.find((known) => known.skill === number);
      if (this.auto[index]) this.setAuto(index, false);
      client.assign(index, number);
      show(button.node, number !== -1);
      toggle(button.icon, "is-plain", number === 0);
      if (number === 0) button.icon.removeAttribute("style");
      else paintSkill(button.icon, skill, index === 0 ? 40 : 44);
      const name = number === 0 ? "Ataque normal" : skill ? skill.name : "vacío";
      button.node.setAttribute("aria-label", `${index === 0 ? "Atacar" : `Botón ${index}`}: ${name}`);
    });
  }

  applySettings(settings) {
    this.stick.floating = settings.floating;
    for (const [kind, button] of Object.entries(this.potions)) toggle(button.node, "is-auto", settings.auto[kind]);
  }

  // The pad's and the stick's scale on this screen.
  resize(size) {
    this.release();
    this.stick.size = size;
  }

  // AUTO on a potion the hero has run out of drinks nothing, so the button says so.
  updatePotion(button, count) {
    setText(button.count, String(count));
    setText(button.badge, count > 0 ? "AUTO" : "VACÍO");
    toggle(button.node, "is-empty", count === 0);
  }

  update(state, unread) {
    const { hero, target, action } = state;
    updateOrb(this.life, hero.life, hero.lifeMax);
    updateOrb(this.mana, hero.mana, hero.manaMax);
    setText(this.map, `${state.map} ${hero.x}, ${hero.y}`);
    show(this.target, Boolean(target));
    if (target) {
      setText(this.targetName, target.name);
      this.targetFill.style.width = `${target.percent}%`;
    }
    toggle(this.helper, "is-on", state.helper);
    this.helper.setAttribute("aria-pressed", String(state.helper));
    show(this.unread, unread > 0);
    setText(this.unread, unread > 9 ? "9+" : String(unread));
    show(this.action, Boolean(action));
    if (action) setText(this.action, `${action.kind === "talk" ? "Hablar" : "Recoger"}: ${action.name}`);
    this.experience.style.setProperty("--share", (state.experience / 100).toFixed(3));
    state.buttons.forEach((button, index) => this.buttons[index].wipe.style.setProperty("--share", button.cooldown.toFixed(2)));
    this.updatePotion(this.potions.life, state.lifePotions);
    this.updatePotion(this.potions.mana, state.manaPotions);
    show(this.fullscreen, canHideBars());
  }
}
