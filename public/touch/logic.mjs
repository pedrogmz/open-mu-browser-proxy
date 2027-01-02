// The touch controls' rules without page or game: tests/touch-logic.test.js covers them.

export const HOLD_MS = 1500;
const STICK_DEAD_ZONE = 0.22;

// Where the finger pulls the stick: the knob's offset, kept inside `radius`, and the walk it asks for (each axis
// -1..1, forward is up the screen). Close to the centre it asks for none.
export function readStick(dx, dy, radius) {
  const length = Math.hypot(dx, dy);
  const scale = length > radius ? radius / length : 1;
  const knob = { x: dx * scale, y: dy * scale };
  if (length < radius * STICK_DEAD_ZONE) return { knob, forward: 0, strafe: 0 };
  return { knob, forward: -knob.y / radius, strafe: knob.x / radius };
}

// What the player sees of the page. Zoomed in with two fingers, the visual viewport is only a part of it.
export function visibleSize(viewport, page) {
  const from = viewport && Math.abs(viewport.scale - 1) < 0.01 ? viewport : page;
  return { width: Math.round(from.width), height: Math.round(from.height) };
}

// The height the play screen's controls need, as touch.css lays them out: the top buttons and, under them, the pad,
// which the player's `size` scales.
const ABOVE_PAD = 74;
const PAD_HEIGHT = 194;

// How much the controls shrink so that none covers another on a low screen: 1 is not at all.
export function fitControls(height, size) {
  return Math.min(1, height / (ABOVE_PAD + PAD_HEIGHT * size));
}

const POTION_INTERVAL_MS = 700;

// Which potion AUTO drinks now: "life", "mana" or null. Life goes first.
export function choosePotion(hero, counts, settings, now, lastDrink) {
  if (!hero || hero.dead || now - lastDrink < POTION_INTERVAL_MS) return null;
  const wants = (kind, value, maximum) =>
    settings.auto[kind] && counts[kind] > 0 && maximum > 0 && (value * 100) / maximum <= settings.threshold[kind];
  if (wants("life", hero.life, hero.lifeMax)) return "life";
  if (wants("mana", hero.mana, hero.manaMax)) return "mana";
  return null;
}

export const CHANNELS = {
  all: { title: "Todo", color: "#F5E5C4", hint: "Escribe a todos", input: 0 },
  party: { title: "Grupo", color: "#62D6B5", hint: "Escribe al grupo", input: 1 },
  guild: { title: "Clan", color: "#A5D05E", hint: "Escribe al clan", input: 2 },
  gens: { title: "Gens", color: "#ECAD4B", hint: "Escribe a tu Gens", input: 3 },
  whisper: { title: "Susurro", color: "#E9A3D8", hint: "Escribe en privado", input: 0 },
  system: { title: "Sistema", color: "#A9CBF2" },
};

// The client's MESSAGE_TYPE to the channel that shows it.
const CHANNEL_OF_TYPE = {
  1: "all",
  2: "whisper",
  3: "system",
  4: "system",
  5: "party",
  6: "guild",
  7: "guild",
  8: "gens",
  9: "system",
};
export function channelOf(type) {
  return CHANNEL_OF_TYPE[type] || "system";
}

export const DEFAULT_SETTINGS = {
  size: 100,
  zoom: 80,
  floating: true,
  auto: { life: true, mana: false },
  threshold: { life: 60, mana: 30 },
};

function numberIn(value, minimum, maximum, fallback) {
  return typeof value === "number" && value >= minimum && value <= maximum ? value : fallback;
}

// Stored settings as they can be used: whatever is missing or out of range falls back to the default.
export function readSettings(stored) {
  const from = stored && typeof stored === "object" ? stored : {};
  const base = DEFAULT_SETTINGS;
  const auto = from.auto || {};
  const threshold = from.threshold || {};
  return {
    size: numberIn(from.size, 85, 110, base.size),
    zoom: numberIn(from.zoom, 70, 120, base.zoom),
    floating: typeof from.floating === "boolean" ? from.floating : base.floating,
    auto: {
      life: typeof auto.life === "boolean" ? auto.life : base.auto.life,
      mana: typeof auto.mana === "boolean" ? auto.mana : base.auto.mana,
    },
    threshold: {
      life: numberIn(threshold.life, 10, 95, base.threshold.life),
      mana: numberIn(threshold.mana, 10, 95, base.threshold.mana),
    },
  };
}

// The skill of each button: attack, 1 and 2 (0 is the plain attack, -1 an empty button). Without a stored choice the
// attack stays plain and the buttons take the first skills; a skill the hero no longer has leaves its button empty.
export function readButtons(stored, skills) {
  const known = new Set(skills.map((skill) => skill.skill));
  if (Array.isArray(stored) && stored.length === 3) {
    return stored.map((skill, index) => (skill === 0 && index === 0 ? 0 : known.has(skill) ? skill : index ? -1 : 0));
  }
  return [0, ...[0, 1].map((index) => (skills[index] ? skills[index].skill : -1))];
}

// Gives `skill` to button `index`; a skill already on another button trades places.
export function assignButton(buttons, index, skill) {
  const next = [...buttons];
  const other = next.indexOf(skill);
  if (other >= 0) next[other] = other !== 0 && next[index] === 0 ? -1 : next[index];
  next[index] = skill;
  return next;
}
