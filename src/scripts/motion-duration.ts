export function motionDuration(element: HTMLElement, speed: "flash" | "fast" | "normal" | "slow") {
  return parseFloat(getComputedStyle(element).getPropertyValue(`--motion-${speed}`)) || 0;
}
