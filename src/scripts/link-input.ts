// A touchscreen with an attached mouse can keep :hover after a tap.
const root = document.documentElement;
let pressed: HTMLAnchorElement | null = null;

function release() {
  pressed?.removeAttribute("data-pressed");
  pressed = null;
}

function leaveTouch() {
  if (!root.hasAttribute("data-touch")) return;
  root.removeAttribute("data-touch");
  release();
}

document.addEventListener("pointerdown", event => {
  if (!event.isPrimary) return;
  if (event.pointerType !== "touch") return leaveTouch();
  root.setAttribute("data-touch", "");
  if (event.target instanceof Element) {
    pressed = event.target.closest("a");
    pressed?.setAttribute("data-pressed", "");
  }
}, true);
document.addEventListener("pointermove", event => {
  if (event.pointerType !== "touch" && (event.movementX || event.movementY)) leaveTouch();
}, true);
document.addEventListener("keydown", leaveTouch, true);
for (const name of ["pointerup", "pointercancel"]) {
  document.addEventListener(name, release, true);
}
window.addEventListener("blur", release);
window.addEventListener("pagehide", release);
