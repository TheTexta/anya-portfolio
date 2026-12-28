import assert from "node:assert/strict";
import test from "node:test";
import { InkWake } from "../src/scripts/ink-wake";

test("CONTACT-012/013: each ink impression stays within 6px and settles by 520ms", () => {
  const wake = new InkWake();
  wake.move(0, 0, 0);
  assert.equal(wake.frame(0, 200), undefined);
  wake.move(240, 0, 10);
  for (const time of [10, 100, 360, 529]) {
    const sample = wake.frame(time, 200)!;
    for (const violet of [false, true]) {
      const {x, y} = sample(120, 10, violet);
      assert.ok(Math.hypot(x, y) * 6 <= 6);
      assert.deepEqual(sample(600, 0, violet), {x:0, y:0});
    }
  }
  const late = wake.frame(529, 200)!;
  assert.ok(late(120, 0, true).x > late(120, 0).x);
  assert.equal(wake.frame(530, 200), undefined);
});
