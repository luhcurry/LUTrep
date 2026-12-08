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
test('test set: same-scene and multi-reference matches improve on no grade', () => {
  // (a single reference from a different scene doesn't yet beat "no grade" on this hard set: see CHANGELOG 1.3.0)
  for (const k of ['same', 'multi']) assert.ok(r[k] < r.none, k);
});
