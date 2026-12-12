import { frame, springValue } from "motion";

// Both controls follow their target's edges. Moving the same springs again
// preserves momentum when a pointer or a keyboard changes direction mid-flight.
export function selectionMotion(track: HTMLElement, marker: HTMLElement, initial: HTMLElement) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const spring = { stiffness: 490, damping: 39, restDelta: 0.1, restSpeed: 1 };
  const left = springValue<number>(0, spring);
  const right = springValue<number>(0, spring);
  let target = initial;

  function paint() {
    // Stretch only while travelling, without overshooting the outside edges.
    const stretch = Math.min(Math.abs(left.getVelocity()) * 0.009, 38);
    marker.style.setProperty("--start", `${Math.max(0, left.get() - stretch)}px`);
    marker.style.setProperty("--end", `${right.get() + stretch}px`);
  }
  function schedule() { frame.render(paint); }
  left.on("change", schedule);
  right.on("change", schedule);

  function move(next: HTMLElement, instant = false) {
    target = next;
    const box = next.getBoundingClientRect();
    const origin = track.getBoundingClientRect().left;
    if (instant || reduced.matches) {
      left.jump(box.left - origin);
      right.jump(box.right - origin);
      paint();
    } else {
      left.set(box.left - origin);
      right.set(box.right - origin);
    }
  }
  const align = () => move(target, true);
  new ResizeObserver(align).observe(track);
  reduced.addEventListener("change", align);
  document.fonts.ready.then(align);
  align();
  return move;
}
