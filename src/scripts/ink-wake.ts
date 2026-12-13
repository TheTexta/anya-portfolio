const lifetime = 520;

type Stroke = {
  x: number; y: number;
  dx: number; dy: number;
  time: number;
};

// Sample the stroke in the same CSS pixels as the Contact letter positions.
export class InkWake {
  private previous?: { x: number; y: number; time: number };
  private strokes: Stroke[] = [];

  move(x: number, y: number, time: number) {
    const from = this.previous;
    this.previous = { x, y, time };
    if (!from) return;
    const dx = x - from.x, dy = y - from.y;
    const distance = Math.hypot(dx, dy);
    if (!distance) return;
    // Fill gaps in a fast flick without joining two unrelated gestures.
    const steps = Math.ceil(distance / 24);
    if (steps > 32 || (time - from.time > lifetime && distance > 96)) return;
    for (let i = 0; i < steps; i++) {
      const t = (i + .5) / steps;
      this.strokes.push({
        x: from.x + t * dx, y: from.y + t * dy,
        dx: dx / steps, dy: dy / steps, time,
      });
    }
    if (this.strokes.length > 80) this.strokes.splice(0, this.strokes.length - 80);
  }

  leave() {
    this.previous = undefined;
  }

  reset() {
    this.leave();
    this.strokes.length = 0;
  }

  frame(now: number, radius: number) {
    while (this.strokes.length && now - this.strokes[0]!.time >= lifetime) this.strokes.shift();
    if (!this.strokes.length) return;

    const pulls = this.strokes.map(({ x, y, dx, dy, time }) => {
      const age = Math.max(0, now - time) / lifetime;
      const strength = (1 - age) ** 2;
      // Let each parcel coast in its original direction, even on reversal.
      const drift = (1 - strength) * 42 / Math.hypot(dx, dy);
      return {
        x: x + dx * drift, y: y + dy * drift,
        dx: dx * strength, dy: dy * strength, age,
      };
    });

    return (x: number, y: number, violet = false) => {
      let vx = 0, vy = 0;
      for (const p of pulls) {
        const u = (x - p.x) / radius, v = (y - p.y) / radius;
        const edge = 1 - u * u - v * v;
        if (edge <= 0) continue;
        // A pair of counter-rotating eddies: pull through the centre and
        // return around the sides. Both velocity and slope vanish at the rim.
        const curl = 6 * (p.dx * v - p.dy * u);
        const weight = edge * edge * (violet ? .65 + 1.6 * p.age : 1);
        vx += (p.dx * edge - curl * v) * weight;
        vy += (p.dy * edge + curl * u) * weight;
      }
      const scale = 1 / Math.sqrt(52 ** 2 + vx * vx + vy * vy);
      return { x: vx * scale, y: vy * scale };
    };
  }
}
