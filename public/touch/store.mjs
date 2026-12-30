// What the player chose, kept in this browser: the settings for everyone, the buttons' skills by character.
import { readButtons, readSettings } from "./logic.mjs";

const SETTINGS_KEY = "mu-touch-settings";
const buttonsKey = (hero) => `mu-touch-buttons:${hero}`;

function read(key) {
  try {
    return JSON.parse(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

// Private windows may refuse to store: the choice then lasts until the page closes.
function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn("[touch] settings not saved", error);
  }
}

export const store = {
  settings: () => readSettings(read(SETTINGS_KEY)),
  saveSettings: (settings) => write(SETTINGS_KEY, settings),
  buttons: (hero, skills) => readButtons(read(buttonsKey(hero)), skills),
  saveButtons: (hero, buttons) => write(buttonsKey(hero), buttons),
};
