// LUTrep test set: measures how well the engine copies known looks. Run: npm run bench
//   node tests/bench/run.mjs [--write]   (--write saves the results as the new baseline)
// Metrics (lower is better, mean Oklab distance × 100 between LUTrep's result and the true graded frame):
//   none    : the ungraded frame (how far off we start)
//   same    : reference = the same frame with the look applied, Match type = same scene
//   cross   : reference = a different photo with the look; default settings
//   multi   : like cross, but with three different reference photos that share the look
//   shots1 / shotsAll : the four photos as four shots of one video, references = the other three photos with the
//             look; error over all four shots with a LUT made from one frame (each in turn) vs from all four
//   drift / driftBal : one scene filmed as four shots whose exposure and white balance drift (darker, warmer,
//             cooler and brighter); every shot should end up like the graded original. One LUT from all four shots,
//             without vs with per-shot balance (each shot's correction, then the shared LUT)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { LOOKS, applyLook } from './looks.mjs';
const require = createRequire(import.meta.url);
const GL = require('../../core/lutrep-core.js');
globalThis.window = globalThis;
require('../../apps/premiere/js/vendor/tiny-inflate.js');
const codec = require('../../apps/premiere/js/codec.js');
const NAMES = ['astronaut', 'coffee', 'chelsea', 'rocket'];
const IMG = Object.fromEntries(NAMES.map((n) => [n, codec.decode(readFileSync(new URL(`../fixtures/${n}.png`, import.meta.url)))]));

function dist(a, b) {
  const T = GL.transfer('rec709').toLin, p = [0, 0, 0], q = [0, 0, 0];
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i += 4) {
    GL.linToOklab(T(a[i] / 255), T(a[i + 1] / 255), T(a[i + 2] / 255), p);
    GL.linToOklab(T(b[i] / 255), T(b[i + 1] / 255), T(b[i + 2] / 255), q);
    s += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); n++;
  }
  return 100 * s / n;
}
// display-linear gains for the drifting shots: as filmed, 0.7 stop darker, warmer, cooler and a little brighter
const DRIFT = [[1, 1, 1], [0.62, 0.62, 0.62], [1.18, 1, 0.8], [1.05, 1.15, 1.45]];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function runBench(engine) {
  const E = engine ? { engine } : {};
  const none = [], same = [], cross = [], multi = [], score = [], shots1 = [], shotsAll = [], drift = [], driftBal = [];
  for (const [lookName, fn] of Object.entries(LOOKS)) {
    for (const name of NAMES) {
      const src = IMG[name], truth = applyLook(fn, src).data;
      none.push(dist(src.data, truth));
      // same scene
      const m1 = GL.fit(src, applyLook(fn, src), {});
      same.push(dist(GL.applyLutToImage(GL.bakeLut(m1, Object.assign({ scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1, skin: 0 }, E), 33), src), truth));
      // different scene: one reference vs three
      const others = NAMES.filter((n) => n !== name).map((n) => applyLook(fn, IMG[n]));
      for (const ref of others) {
        const m = GL.fit(src, ref, {}), lut = GL.bakeLut(m, E, 33);
        cross.push(dist(GL.applyLutToImage(lut, src), truth));
        score.push(GL.matchScore(m, lut).closer);
      }
      const mm = GL.fit(src, others, {});
      multi.push(dist(GL.applyLutToImage(GL.bakeLut(mm, E, 33), src), truth));
      // one video, four shots: a LUT from one frame vs from every shot
      const frames = NAMES.map((n) => IMG[n]), truths = frames.map((f) => applyLook(fn, f).data);
      const overShots = (lut) => mean(frames.map((f, i) => dist(GL.applyLutToImage(lut, f), truths[i])));
      for (const f of frames) shots1.push(overShots(GL.bakeLut(GL.fit(f, others, {}), E, 33)));
      shotsAll.push(overShots(GL.bakeLut(GL.fit(frames, others, {}), E, 33)));
      // one scene, four shots with exposure / white balance drift
      const small = codec.downscale(src, 320), smallTruth = applyLook(fn, small).data;
      const drifted = DRIFT.map((g) => GL.applyCdlToImage({ slope: g.map((x) => Math.pow(x, 1 / 2.4)), offset: [0, 0, 0], power: [1, 1, 1] }, small));
      const plain = GL.bakeLut(GL.fit(drifted, others, {}), E, 33);
      drift.push(mean(drifted.map((f) => dist(GL.applyLutToImage(plain, f), smallTruth))));
      const bal = GL.balanceShots(drifted.map((f) => [f])).shots, even = drifted.map((f, i) => GL.applyCdlToImage(bal[i].cdl, f));
      const balLut = GL.bakeLut(GL.fit(even, others, {}), E, 33);
      driftBal.push(mean(even.map((f) => dist(GL.applyLutToImage(balLut, f), smallTruth))));
    }
  }
  return { none: mean(none), same: mean(same), cross: mean(cross), multi: mean(multi), score: mean(score), shots1: mean(shots1), shotsAll: mean(shotsAll), drift: mean(drift), driftBal: mean(driftBal) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = runBench();
  console.log(`LUTrep ${GL.VERSION} test set (${Object.keys(LOOKS).length} looks × ${NAMES.length} photos)`);
  if (process.argv.includes('--classic')) {
    const c = runBench('classic');
    console.log(`  Classic engine: same ${c.same.toFixed(2)} · 1 reference ${c.cross.toFixed(2)} · 3 references ${c.multi.toFixed(2)} · score ${(c.score * 100).toFixed(1)}%`);
  }
  console.log(`  no grade at all, error   ${r.none.toFixed(2)}`);
  console.log(`  same scene, error        ${r.same.toFixed(2)}`);
  console.log(`  1 reference, error       ${r.cross.toFixed(2)}`);
  console.log(`  3 references, error      ${r.multi.toFixed(2)}`);
  console.log(`  match score (gap closed) ${(r.score * 100).toFixed(1)}%`);
  console.log(`  4 shots, LUT from 1 frame   ${r.shots1.toFixed(2)}`);
  console.log(`  4 shots, LUT from all 4     ${r.shotsAll.toFixed(2)}`);
  console.log(`  drifting shots, one LUT     ${r.drift.toFixed(2)}`);
  console.log(`  drifting shots, balanced    ${r.driftBal.toFixed(2)}`);
  if (process.argv.includes('--write')) {
    writeFileSync(new URL('./baseline.json', import.meta.url), JSON.stringify({ version: GL.VERSION, ...r }, null, 2) + '\n');
    console.log('baseline saved');
  }
}
