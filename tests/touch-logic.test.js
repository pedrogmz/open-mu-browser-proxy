const assert = require("node:assert/strict");
const { test, before } = require("node:test");

let logic;
before(async () => {
  logic = await import("../public/touch/logic.mjs");
});

const HERO = { life: 500, lifeMax: 1000, mana: 100, manaMax: 1000, dead: false };
const settings = (auto, threshold = { life: 60, mana: 30 }) => ({ auto, threshold });

test("the stick asks for no walk near its centre and stays inside its radius", () => {
  assert.deepEqual(logic.readStick(5, 5, 48).strafe, 0);
  const far = logic.readStick(480, 0, 48);
  assert.equal(far.knob.x, 48);
  assert.equal(far.strafe, 1);
  assert.equal(logic.readStick(0, -48, 48).forward, 1);
});

test("AUTO drinks life before mana, below its threshold", () => {
  const counts = { life: 3, mana: 3 };
  assert.equal(logic.choosePotion(HERO, counts, settings({ life: true, mana: true }), 1000, 0), "life");
  assert.equal(logic.choosePotion(HERO, counts, settings({ life: false, mana: true }), 1000, 0), "mana");
  assert.equal(logic.choosePotion(HERO, counts, settings({ life: true, mana: false }, { life: 40, mana: 30 }), 1000, 0), null);
});

test("AUTO waits between drinks, and needs potions and a living hero", () => {
  const auto = settings({ life: true, mana: false });
  assert.equal(logic.choosePotion(HERO, { life: 3, mana: 0 }, auto, 1000, 900), null);
  assert.equal(logic.choosePotion(HERO, { life: 0, mana: 0 }, auto, 1000, 0), null);
  assert.equal(logic.choosePotion({ ...HERO, dead: true }, { life: 3, mana: 0 }, auto, 1000, 0), null);
});

test("stored settings out of range fall back to the defaults", () => {
  const read = logic.readSettings({ size: 500, zoom: 90, threshold: { life: "x" } });
  assert.equal(read.size, 100);
  assert.equal(read.zoom, 90);
  assert.deepEqual(read.threshold, { life: 60, mana: 30 });
  assert.equal(logic.readSettings(null).zoom, 80);
});

test("buttons start with the first two skills and drop a skill the hero lost", () => {
  const skills = [{ skill: 10 }, { skill: 11 }, { skill: 12 }];
  assert.deepEqual(logic.readButtons(null, skills), [0, 10, 11]);
  assert.deepEqual(logic.readButtons(null, []), [0, -1, -1]);
  assert.deepEqual(logic.readButtons([12, 99, 10], skills), [12, -1, 10]);
});

test("a skill given to a second button trades places, the plain attack stays on its own", () => {
  assert.deepEqual(logic.assignButton([0, 10, 11], 1, 11), [0, 11, 10]);
  assert.deepEqual(logic.assignButton([0, 10, 11], 0, 11), [11, 10, -1]);
  assert.deepEqual(logic.assignButton([12, 10, 11], 1, 12), [10, 12, 11]);
});

test("the controls shrink only on a screen too low for them", () => {
  assert.equal(logic.fitControls(400, 1), 1);
  assert.equal(logic.fitControls(295, 1.1), 1);
  const fit = logic.fitControls(211, 1);
  assert.ok(fit > 0.75 && fit < 0.8);
  assert.ok(logic.fitControls(211, 1.1) < fit);
});

test("the visible size ignores the visual viewport while the page is zoomed", () => {
  const page = { width: 822, height: 400 };
  assert.deepEqual(logic.visibleSize({ width: 822.4, height: 211.2, scale: 1 }, page), { width: 822, height: 211 });
  assert.deepEqual(logic.visibleSize({ width: 411, height: 200, scale: 2 }, page), page);
  assert.deepEqual(logic.visibleSize(undefined, page), page);
});
