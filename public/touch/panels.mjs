// The touch layer's own windows: menu, skills, settings, chat and login. One is open at a time.
import { client, paintSkill } from "./client.mjs";
import { element, picture, setText, show } from "./dom.mjs";
import { CHANNELS, DEFAULT_SETTINGS, channelOf } from "./logic.mjs";

function panel(title, className, close, ...children) {
  return element(
    "section",
    { class: `panel ${className}`, role: "dialog", "aria-label": title, hidden: "" },
    element(
      "header",
      { class: "panel-head" },
      element("h2", {}, title),
      element("button", { type: "button", class: "panel-close", "aria-label": "Cerrar", onclick: close }, picture("i_close")),
    ),
    ...children,
  );
}

export class MenuPanel {
  constructor(open, close) {
    const entry = (title, icon, action) =>
      element(
        "button",
        {
          type: "button",
          class: "menu-entry",
          onclick: () => {
            close();
            action();
          },
        },
        picture(icon),
        title,
      );
    this.node = panel(
      "Menú",
      "panel-menu",
      close,
      element(
        "div",
        { class: "menu-grid" },
        entry("Mapas", "i_gens", () => client.openWindow("maps")),
        entry("Personaje", "i_slot_helm", () => client.openTopWindow("character")),
        entry("Habilidades", "i_slot_sword", () => open("skills")),
        entry("Misiones", "i_quest", () => client.openWindow("quest")),
        entry("Grupo", "i_party", () => client.openWindow("party")),
        entry("Amigos", "i_chat", () => client.openTopWindow("friends")),
        entry("Tienda", "i_shop", () => client.openTopWindow("shop")),
        entry("Helper", "i_auto", () => client.openWindow("helper")),
        entry("Controles", "i_gear", () => open("settings")),
        entry("Pantalla", "i_slot_wings", toggleFullscreen),
        entry("Más", "i_master", () => client.openTopWindow("menu")),
      ),
    );
  }
}

// Full screen where the browser has it (not on an iPhone), turned to landscape where that can be asked for.
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await screen.orientation.lock("landscape");
  } catch (error) {
    console.warn("[touch] full screen", error);
  }
}

const BUTTON_TITLES = ["Ataque", "Botón 1", "Botón 2"];
const PLAIN_ATTACK = { skill: 0, name: "Ataque normal" };

export class SkillsPanel {
  // choose(button, skill) stores the choice.
  constructor(choose, close) {
    this.choose = choose;
    this.selected = 1;
    this.buttons = [0, -1, -1];
    this.skills = [];
    this.slots = element("div", { class: "skill-slots" });
    this.book = element("div", { class: "skill-book" });
    this.hint = element("p", { class: "panel-hint" });
    this.node = panel(
      "Habilidades",
      "panel-skills",
      close,
      element("div", { class: "skill-columns" }, this.slots, element("div", {}, this.book, this.hint)),
    );
  }

  update(buttons, skills) {
    this.buttons = buttons;
    this.skills = skills;
    this.render();
  }

  find(number) {
    return this.skills.find((skill) => skill.skill === number);
  }

  render() {
    this.slots.replaceChildren(
      ...BUTTON_TITLES.map((title, index) => {
        const icon = element("span", { class: "skill-icon" });
        this.paint(icon, this.buttons[index], 32);
        const select = () => {
          this.selected = index;
          this.render();
        };
        const pressed = String(index === this.selected);
        return element("button", { type: "button", class: "skill-slot", "aria-pressed": pressed, onclick: select }, icon, title);
      }),
    );
    const choices = this.selected === 0 ? [PLAIN_ATTACK, ...this.skills] : this.skills;
    this.book.replaceChildren(...choices.map((skill) => this.choice(skill)));
    const current = this.buttons[this.selected];
    const name = current === 0 ? PLAIN_ATTACK.name : (this.find(current) || { name: "vacío" }).name;
    setText(this.hint, `${BUTTON_TITLES[this.selected]}: ${name}. Toca una habilidad para cambiarlo.`);
  }

  choice(skill) {
    const icon = element("span", { class: "skill-icon" });
    this.paint(icon, skill.skill, 34);
    const chosen = String(skill.skill === this.buttons[this.selected]);
    return element(
      "button",
      {
        type: "button",
        class: "skill-choice",
        "aria-label": skill.name,
        "aria-pressed": chosen,
        onclick: () => this.choose(this.selected, skill.skill),
      },
      icon,
    );
  }

  paint(icon, number, width) {
    if (number === 0) icon.classList.add("is-plain");
    else paintSkill(icon, this.find(number), width);
  }
}

export class SettingsPanel {
  // change(settings) stores and applies them.
  constructor(settings, change, close) {
    this.change = change;
    this.settings = settings;
    this.rows = element("div", { class: "setting-rows" });
    this.node = panel(
      "Controles",
      "panel-settings",
      close,
      this.rows,
    );
    this.render();
  }

  apply(settings) {
    this.settings = settings;
    this.change(settings);
    this.render();
  }

  render() {
    const { size, zoom, threshold, floating } = this.settings;
    this.rows.replaceChildren(
      this.range("Tamaño", size, [85, 110], (value) => ({ size: value })),
      this.range("Zoom de cámara", zoom, [70, 120], (value) => ({ zoom: value })),
      this.range("Poción de vida al", threshold.life, [10, 95], (value) => ({
        threshold: { ...this.settings.threshold, life: value },
      })),
      this.range("Poción de maná al", threshold.mana, [10, 95], (value) => ({
        threshold: { ...this.settings.threshold, mana: value },
      })),
      element(
        "div",
        { class: "setting-buttons" },
        this.button(floating ? "Joystick donde tocas" : "Joystick fijo", () => ({ ...this.settings, floating: !floating })),
        this.button("Restaurar", () => structuredClone(DEFAULT_SETTINGS)),
      ),
    );
  }

  button(title, settings) {
    return element("button", { type: "button", class: "wide-button", onclick: () => this.apply(settings()) }, title);
  }

  range(title, value, [min, max], changed) {
    const text = element("span", {}, `${title} ${value} %`);
    const oninput = (event) => {
      const next = Number(event.target.value);
      setText(text, `${title} ${next} %`);
      this.settings = { ...this.settings, ...changed(next) };
      this.change(this.settings);
    };
    return element("label", { class: "setting-row" }, text, element("input", { type: "range", min, max, step: 5, value, oninput }));
  }
}

const LINES_KEPT = 100;

export class ChatPanel {
  constructor(close) {
    this.channel = "all";
    this.last = 0;
    this.lines = [];
    this.unread = 0;
    this.tabs = element("nav", { class: "chat-tabs" });
    this.to = element("input", { class: "chat-to", "aria-label": "Nombre del personaje", placeholder: "Nombre", maxlength: 10 });
    this.text = element("input", { class: "chat-text", "aria-label": "Mensaje", maxlength: 89, enterkeyhint: "send" });
    this.form = element(
      "form",
      {
        class: "chat-form",
        onsubmit: (event) => {
          event.preventDefault();
          this.send();
        },
      },
      this.to,
      this.text,
      element("button", { type: "submit" }, "Enviar"),
    );
    this.log = element("div", { class: "chat-log", role: "log" });
    this.node = element(
      "section",
      { class: "panel panel-chat", role: "dialog", "aria-label": "Chat", hidden: "" },
      element(
        "header",
        { class: "panel-head" },
        this.tabs,
        element("button", { type: "button", class: "panel-close", "aria-label": "Cerrar chat", onclick: close }, picture("i_close")),
      ),
      this.form,
      this.log,
    );
    this.select("all");
  }

  isOpen() {
    return !this.node.hidden;
  }

  select(channel) {
    this.channel = channel;
    this.tabs.replaceChildren(
      ...Object.entries(CHANNELS).map(([key, { title }]) =>
        element("button", { type: "button", "aria-pressed": String(key === channel), onclick: () => this.select(key) }, title),
      ),
    );
    show(this.form, channel !== "system");
    show(this.to, channel === "whisper");
    this.text.placeholder = CHANNELS[channel].hint || "";
    this.render();
  }

  opened() {
    this.unread = 0;
    this.render();
  }

  // Takes what the client said since the last time.
  poll() {
    const news = client.messagesAfter(this.last);
    if (news.length === 0) return;
    this.last = news[news.length - 1].number;
    const lines = news.map((message) => ({ ...message, channel: channelOf(message.type) }));
    this.lines = [...this.lines, ...lines].slice(-LINES_KEPT);
    if (this.isOpen()) this.render();
    else this.unread += lines.filter((line) => line.channel !== "system").length;
  }

  render() {
    const shown = this.lines.filter((line) => this.channel === "all" || line.channel === this.channel);
    this.log.replaceChildren(...shown.map((line) => this.line(line)));
    this.log.scrollTop = this.log.scrollHeight;
  }

  line({ sender, text, channel }) {
    const node = element("p", { style: `color: ${CHANNELS[channel].color}` });
    if (sender) node.append(element("button", { type: "button", onclick: () => this.whisperTo(sender) }, `${sender}:`), " ");
    node.append(text);
    return node;
  }

  whisperTo(name) {
    this.to.value = name;
    this.select("whisper");
  }

  send() {
    const text = this.text.value.trim();
    const to = this.channel === "whisper" ? this.to.value.trim() : "";
    if (!text || (this.channel === "whisper" && !to)) return;
    if (client.say(text, to, CHANNELS[this.channel].input)) this.text.value = "";
  }
}

// The client's own login fields raise no keyboard on a phone. The password goes to the client and is not kept.
export class LoginPanel {
  constructor() {
    const user = element("input", { name: "username", autocomplete: "username", autocapitalize: "none", spellcheck: "false", maxlength: 10, placeholder: "Cuenta", "aria-label": "Cuenta" });
    const password = element("input", { name: "password", type: "password", autocomplete: "current-password", maxlength: 20, placeholder: "Contraseña", "aria-label": "Contraseña" });
    const onsubmit = (event) => {
      event.preventDefault();
      if (!user.value || !password.value) return;
      client.login(user.value, password.value);
      document.activeElement.blur();
    };
    this.node = element(
      "form",
      { class: "panel panel-login", hidden: "", onsubmit },
      element("h2", {}, "Entrar a KryonMU"),
      user,
      password,
      element("button", { type: "submit", class: "wide-button" }, "Entrar"),
    );
  }
}
