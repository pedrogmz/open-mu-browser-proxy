// The game client's side of the touch controls: its MuWeb_Touch* exports (docs/web-touch-controls.md in the client
// repository) and the pictures the page borrows from its data.

function module() {
  return window.Module || {};
}

function call(name, ...values) {
  const run = module()[`_${name}`];
  return run ? run(...values) : 0;
}

function callJson(name, ...values) {
  const text = module().ccall(name, "string", values.map(() => "number"), values);
  return JSON.parse(text);
}

export const POTIONS = { life: 0, mana: 1 };
export const WINDOWS = { helper: 0, maps: 1, party: 2, quest: 3 };
// MuWeb_TopButtonClick's buttons.
export const TOP_WINDOWS = { shop: 0, character: 1, inventory: 2, friends: 3, menu: 4 };

export const client = {
  // The runtime is up and this client build has the touch exports.
  isReady: () => Boolean(window.muRuntimeReady && module()._MuWeb_TouchState),
  isTooOld: () => Boolean(window.muRuntimeReady && !module()._MuWeb_TouchState),
  enable: (on) => call("MuWeb_TouchEnable", on ? 1 : 0),
  state: () => callJson("MuWeb_TouchState"),
  skills: () => callJson("MuWeb_TouchSkills"),
  messagesAfter: (number) => callJson("MuWeb_TouchMessages", number),
  stick: (forward, strafe) => call("MuWeb_TouchStick", forward, strafe),
  assign: (button, skill) => call("MuWeb_TouchAssign", button, skill),
  hold: (button, held) => call("MuWeb_TouchHold", button, held ? 1 : 0),
  auto: (button, on) => call("MuWeb_TouchAuto", button, on ? 1 : 0),
  releaseAll: () => call("MuWeb_TouchReleaseAll"),
  drink: (potion) => call("MuWeb_TouchDrink", POTIONS[potion]) === 1,
  interact: () => call("MuWeb_TouchInteract"),
  helper: () => call("MuWeb_TouchHelper"),
  openWindow: (name) => call("MuWeb_TouchWindow", WINDOWS[name]),
  openTopWindow: (name) => call("MuWeb_TopButtonClick", TOP_WINDOWS[name]),
  closeWindows: () => call("MuWeb_TouchCloseWindows"),
  zoom: (percent) => call("MuWeb_TouchZoom", percent),
  say: (text, whisperTo, channel) =>
    module().ccall("MuWeb_TouchSay", "number", ["string", "string", "number"], [text, whisperTo, channel]) === 1,
  login: (user, password) => module().ccall("MuWeb_SubmitLogin", "boolean", ["string", "string"], [user, password]),
};

// UI::Skills::Icon::Atlas to its picture in the client's data; 5, the master skills, has no picture here.
const ATLAS_FILES = {
  1: "/Data/Interface/newui_skill.jpg",
  2: "/Data/Interface/newui_skill2.jpg",
  3: "/Data/Interface/newui_skill3.jpg",
  4: "/Data/Interface/newui_command.jpg",
  6: "/Data/Interface/NewClasses/later_class_skills.jpg",
};
const CELL = { width: 20, height: 28, atlas: 256 };
const atlasUrls = new Map();

function atlasUrl(atlas) {
  if (!atlasUrls.has(atlas)) {
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([module().FS.readFile(ATLAS_FILES[atlas])], { type: "image/jpeg" }));
    } catch (error) {
      console.warn("[touch] no skill pictures for atlas", atlas, error);
    }
    atlasUrls.set(atlas, url);
  }
  return atlasUrls.get(atlas);
}

// Paints the skill's icon as the background of `element`, `width` pixels wide.
export function paintSkill(element, skill, width) {
  const url = skill && ATLAS_FILES[skill.atlas] ? atlasUrl(skill.atlas) : "";
  const scale = width / CELL.width;
  element.style.width = `${width}px`;
  element.style.height = `${CELL.height * scale}px`;
  element.style.backgroundImage = url ? `url(${url})` : "none";
  if (!url) return;
  element.style.backgroundSize = `${CELL.atlas * scale}px`;
  element.style.backgroundPosition = `${-skill.column * width}px ${-skill.row * CELL.height * scale}px`;
}
