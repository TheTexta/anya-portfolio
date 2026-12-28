import { frame, springValue } from "motion";
import { motionDuration } from "./motion-duration";

// Retarget both edges without resetting their velocity during a reversal.
export function selectionMotion(track: HTMLElement, marker: HTMLElement, name: HTMLElement) {
  const spring = { stiffness: 490, damping: 39, restDelta: 0.1, restSpeed: 1 };
  const left = springValue<number>(0, spring);
  const right = springValue<number>(0, spring);
  let state: "idle" | "active" | "exiting" = "idle";
  let collapse: number | undefined;
  let width = 0;

  function paint() {
    if (state !== "active") return;
    const stretch = left.isAnimating() ? Math.min(Math.abs(left.getVelocity()) * 0.009, 38) : 0;
    marker.style.setProperty("--start", `${Math.max(0, left.get() - stretch)}px`);
    marker.style.setProperty("--end", `${Math.min(width, right.get() + stretch)}px`);
  }
  function schedule() { frame.render(paint); }
  left.on("change", schedule);
  right.on("change", schedule);
  // Velocity can still reflect the last movement when the spring settles.
  left.on("animationComplete", schedule);

  function hide() {
    state = "idle";
    marker.style.removeProperty("--start");
    marker.style.removeProperty("--end");
  }
  return function move(next?: HTMLElement, instant = false) {
    if (!next) {
      if (state === "idle" || (state === "exiting" && !instant)) return;
      state = "exiting";
      left.stop();
      right.stop();
      marker.style.transition = instant ? "none" : "opacity var(--motion-fast)";
      marker.style.opacity = "0";
      clearTimeout(collapse);
      if (instant) hide();
      else collapse = window.setTimeout(hide, motionDuration(marker, "fast"));
      return;
    }

    clearTimeout(collapse);
    const box = next.getBoundingClientRect();
    const origin = track.getBoundingClientRect();
    width = origin.width;
    if (state === "idle" && !instant) {
      const home = name.getBoundingClientRect();
      const centre = (home.left + home.right) / 2 - origin.left;
      left.jump(centre);
      right.jump(centre);
    }
    state = "active";
    marker.style.transition = instant ? "none" : "opacity var(--motion-flash)";
    marker.style.opacity = "1";
    if (instant) {
      left.jump(box.left - origin.left);
      right.jump(box.right - origin.left);
    } else {
      left.set(box.left - origin.left);
      right.set(box.right - origin.left);
    }
    paint();
  };
}
