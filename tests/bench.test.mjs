// The test set must not get worse than the saved baseline (tests/bench/baseline.json).
// After an intended improvement, run `npm run bench -- --write` and commit the new baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runBench } from './bench/run.mjs';

const base = JSON.parse(readFileSync(new URL('./bench/baseline.json', import.meta.url)));
const r = runBench();

test('test set: no regression against the baseline', () => {
  for (const k of ['same', 'cross', 'multi']) assert.ok(r[k] <= base[k] * 1.03 + 0.02, `${k}: ${r[k].toFixed(3)} vs baseline ${base[k].toFixed(3)}`);
  assert.ok(r.score >= base.score - 0.02, `score ${r.score} vs ${base.score}`);
});
test('test set: several references beat one', () => {
  assert.ok(r.multi < r.cross * 0.95, `multi ${r.multi.toFixed(2)} vs single ${r.cross.toFixed(2)}`);
});
test('test set: a LUT made from every shot fits the video better than one made from a single frame', () => {
  assert.ok(r.shotsAll < r.shots1 * 0.97, `all shots ${r.shotsAll.toFixed(2)} vs one frame ${r.shots1.toFixed(2)}`);
  if (base.shotsAll != null) assert.ok(r.shotsAll <= base.shotsAll * 1.03 + 0.02, 'shotsAll regression');
});
test('test set: same-scene and multi-reference matches improve on no grade', () => {
  // (one reference from a different scene still doesn't beat "no grade" on this hard set: see CHANGELOG 1.4.0)
  for (const k of ['same', 'multi']) assert.ok(r[k] < r.none, k);
});
test('test set: per-shot balance makes one LUT fit drifting shots better', () => {
  assert.ok(r.driftBal < r.drift * 0.9, `balanced ${r.driftBal.toFixed(2)} vs not ${r.drift.toFixed(2)}`);
  if (base.driftBal != null) assert.ok(r.driftBal <= base.driftBal * 1.03 + 0.02, 'driftBal regression');
});
