// LUTrep test set: measures how well the engine copies known looks. Run: npm run bench
//   node tests/bench/run.mjs [--write]   (--write saves the results as the new baseline)
// Metrics (lower is better, mean Oklab distance × 100 between LUTrep's result and the true graded frame):
//   none    : the ungraded frame (how far off we start)
//   same    : reference = the same frame with the look applied, Match type = same scene
//   cross   : reference = a different photo with the look; default settings
//   multi   : like cross, but with three different reference photos that share the look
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
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function runBench(engine) {
  const E = engine ? { engine } : {};
  const none = [], same = [], cross = [], multi = [], score = [];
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
    }
  }
  return { none: mean(none), same: mean(same), cross: mean(cross), multi: mean(multi), score: mean(score) };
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
  if (process.argv.includes('--write')) {
    writeFileSync(new URL('./baseline.json', import.meta.url), JSON.stringify({ version: GL.VERSION, ...r }, null, 2) + '\n');
    console.log('baseline saved');
  }
}
