import test from "node:test"; import assert from "node:assert/strict"; import { scale, path, spread, under } from "../site/chart.js";
test("the scale starts at zero and ends on a round number above the highest value", () => { const s = scale([[31, 47], [90, null]]); assert.deepEqual([s.lo, s.hi, s.ticks], [0, 100, [0, 50, 100]]); });
test("losses go below the zero line", () => { const s = scale([[-20, 40]]); assert.ok(s.lo <= -20 && s.hi >= 40 && s.ticks.includes(0)); assert.ok(s.y(-20) > s.y(0) && s.y(0) > s.y(40)); });
test("heights are measured from the top, in percent", () => { const s = scale([[0, 100]]); assert.equal(s.y(s.hi), 0); assert.equal(s.y(s.lo), 100); });
test("all zeros still has a scale", () => { const s = scale([[0, 0]]); assert.ok(s.hi > s.lo); assert.equal(s.y(0), 100); });
test("no figures means no scale", () => assert.equal(scale([[null, null], [null, null]]), null));
test("a line stops at a missing figure and starts again after it", () => { const y = (v) => 100 - v; assert.equal(path([10, 20, null, 40, 50], y), "M0 90L25 80M75 60L100 50"); });
test("a figure on its own is drawn as a dot", () => { const y = (v) => 100 - v; assert.equal(path([null, 20, null], y), "M50 80h0"); assert.equal(path([7], y), "M100 93h0"); });
test("labels that would overlap are moved apart but keep their order", () => {
  assert.deepEqual(spread([50, 52, 120], 20, 200), [41, 61, 120]); assert.deepEqual(spread([190, 195], 20, 200), [170, 190]); assert.deepEqual(spread([5, 100], 20, 200), [10, 100]); assert.deepEqual(spread([60, 10, 12], 20, 200), [60, 10, 30]); assert.deepEqual(spread([100, 100, 100], 20, 200), [80, 100, 120]);
});
test("the shading under a line stops at the zero line and skips lone figures", () => { const y = (v) => 100 - v; assert.equal(under([10, 20, null, 40], y, 100), "M0 90L33.33 80L33.33 100L0 100Z"); assert.equal(under([null, 5], y, 100), ""); });
