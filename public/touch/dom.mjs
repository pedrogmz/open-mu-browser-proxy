// Small helpers to build the touch layer's elements.

export function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "class") node.className = value;
    else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (value !== undefined && value !== null) node.setAttribute(name, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

export function picture(name, className) {
  return element("img", { src: `touch/art/${name}.png`, alt: "", draggable: "false", class: className });
}

// Writes only what changed: the state comes ten times a second.
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function toggle(node, className, on) {
  if (node.classList.contains(className) !== on) node.classList.toggle(className, on);
}

export function show(node, on) {
  if (node.hidden === on) node.hidden = !on;
}
