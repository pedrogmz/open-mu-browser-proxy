// Touch controls over the game canvas, for phones and tablets. ?touch=1 shows them anywhere, ?touch=0 never.
import { client } from "./client.mjs";
import { element, show } from "./dom.mjs";
import { FullscreenGate, turnNotice } from "./fullscreen.mjs";
import { Hud } from "./hud.mjs";
import { assignButton, choosePotion, fitControls } from "./logic.mjs";
import { ChatPanel, LoginPanel, MenuPanel, SettingsPanel, SkillsPanel } from "./panels.mjs";
import { store } from "./store.mjs";
import { watchViewport } from "./viewport.mjs";

const POLL_MS = 100;
const SKILLS_EVERY = 20;

function wantsTouch() {
  const asked = new URLSearchParams(window.location.search).get("touch");
  if (asked !== null) return asked === "1";
  return navigator.maxTouchPoints > 0 && window.matchMedia("(pointer: coarse)").matches;
}

class TouchControls {
  constructor() {
    this.settings = store.settings();
    this.heroName = "";
    this.buttons = [0, -1, -1];
    this.skills = [];
    this.polls = 0;
    this.lastDrink = 0;

    const close = () => this.open("");
    this.hud = new Hud({ openPanel: (name) => this.open(name), togglePotionAuto: (kind) => this.togglePotionAuto(kind) });
    this.panels = {
      menu: new MenuPanel((name) => this.open(name), close),
      skills: new SkillsPanel((button, skill) => this.assign(button, skill), close),
      settings: new SettingsPanel(this.settings, (settings) => this.changeSettings(settings), close),
      chat: new ChatPanel(close),
    };
    this.login = new LoginPanel();
    this.gate = new FullscreenGate();
    this.height = window.innerHeight;
    this.closeWindows = element("button", { type: "button", class: "close-windows", hidden: "", onclick: () => client.closeWindows() }, "Cerrar");
    this.layer = element(
      "div",
      { id: "touch-layer", hidden: "" },
      this.hud.node,
      this.closeWindows,
      ...Object.values(this.panels).map((panel) => panel.node),
      this.login.node,
      this.gate.node,
    );
    this.keepKeysAndMenus();
    this.changeSettings(this.settings);
  }

  // The client listens for keys on the window: what is typed in these fields must not reach the game.
  keepKeysAndMenus() {
    for (const type of ["keydown", "keyup", "keypress"]) this.layer.addEventListener(type, (event) => event.stopPropagation());
    this.layer.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  start() {
    document.body.append(this.layer);
    client.enable(true);
    watchViewport(({ height }) => {
      this.height = height;
      this.fitHud();
    });
    const release = () => this.hud.release();
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    window.setInterval(() => this.poll(), POLL_MS);
  }

  open(name) {
    this.hud.release();
    for (const [key, panel] of Object.entries(this.panels)) show(panel.node, key === name && panel.node.hidden);
    if (name === "chat" && this.panels.chat.isOpen()) this.panels.chat.opened();
    if (name === "skills") this.panels.skills.update(this.buttons, this.skills);
  }

  poll() {
    const state = client.state();
    const inWorld = state.scene === "world";
    // From the client's first screen on, the server list, which is none of the page's.
    const asking = this.gate.update(!inWorld);
    show(this.layer, inWorld || asking || state.scene === "login");
    show(this.login.node, state.scene === "login" && !state.dialog && !asking);
    if (inWorld) this.play(state);
    else this.leaveWorld();
  }

  leaveWorld() {
    show(this.hud.node, false);
    show(this.closeWindows, false);
    if (this.heroName === "") return;
    this.heroName = "";
    this.open("");
    this.hud.stopAutos();
    client.releaseAll();
  }

  play(state) {
    if (state.hero.name !== this.heroName) this.enterWorld(state.hero.name);
    else if (this.polls++ % SKILLS_EVERY === 0) this.readSkills();

    const covered = state.window || state.dialog;
    if (covered && !this.hud.node.hidden) this.hud.release();
    show(this.hud.node, !covered);
    show(this.closeWindows, state.window && !state.dialog);
    if (state.hero.dead) this.hud.stopAutos();
    this.panels.chat.poll();
    this.hud.update(state, this.panels.chat.unread);
    this.drinkByItself(state);
  }

  enterWorld(name) {
    this.heroName = name;
    this.skills = [];
    this.readSkills();
    client.zoom(this.settings.zoom);
  }

  // The skill list comes after the hero and changes when a skill is learned.
  readSkills() {
    const skills = client.skills();
    const same = skills.length === this.skills.length && skills.every((skill, index) => skill.skill === this.skills[index].skill);
    if (same && skills.length > 0) return;
    this.skills = skills;
    this.setButtons(store.buttons(this.heroName, skills));
  }

  setButtons(buttons) {
    this.buttons = buttons;
    this.hud.setButtons(buttons, this.skills);
    this.panels.skills.update(buttons, this.skills);
  }

  assign(button, skill) {
    this.setButtons(assignButton(this.buttons, button, skill));
    store.saveButtons(this.heroName, this.buttons);
  }

  changeSettings(settings) {
    const zoomed = settings.zoom !== this.settings.zoom;
    this.settings = settings;
    store.saveSettings(settings);
    this.hud.applySettings(settings);
    this.fitHud();
    if (zoomed && this.heroName) client.zoom(settings.zoom);
  }

  fitHud() {
    const size = this.settings.size / 100;
    const fit = fitControls(this.height, size);
    this.layer.style.setProperty("--fit", fit);
    this.layer.style.setProperty("--size", size * fit);
    this.hud.resize(size * fit);
  }

  togglePotionAuto(kind) {
    const auto = { ...this.settings.auto, [kind]: !this.settings.auto[kind] };
    const settings = { ...this.settings, auto };
    this.panels.settings.settings = settings;
    this.changeSettings(settings);
  }

  drinkByItself(state) {
    const now = performance.now();
    const counts = { life: state.lifePotions, mana: state.manaPotions };
    const potion = choosePotion(state.hero, counts, this.settings, now, this.lastDrink);
    if (potion && client.drink(potion)) this.lastDrink = now;
  }
}

function whenClientReady(start) {
  const timer = window.setInterval(() => {
    if (client.isTooOld()) {
      window.clearInterval(timer);
      console.warn("[touch] this client build has no touch controls");
    }
    if (!client.isReady()) return;
    window.clearInterval(timer);
    start();
  }, POLL_MS);
}

if (wantsTouch()) {
  // Outside the layer: it shows from the download on, in every scene.
  document.body.append(turnNotice());
  whenClientReady(() => {
    window.muTouch = new TouchControls();
    window.muTouch.start();
  });
}
