// Run with: npm test   (Node 18+, no dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const GL = require('../core/lutrep-core.js');
const PROFILES = require('../core/profiles.js');
import { readFileSync } from 'node:fs';
globalThis.window = globalThis;
require('../apps/premiere/js/vendor/tiny-inflate.js');
const codec = require('../apps/premiere/js/codec.js');
const fixture = (name) => codec.decode(readFileSync(new URL(`./fixtures/${name}.png`, import.meta.url)));

// ---------- synthetic test images ----------
function scene(w, h, seed) {
  // gradients + colour patches + a skin-ish patch; deterministic per seed
  const d = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const patches = Array.from({ length: 10 }, () => ({ x: rnd() * w, y: rnd() * h, r: 10 + rnd() * w / 4, c: [rnd(), rnd(), rnd()] }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = [x / w * 0.8 + 0.1, y / h * 0.7 + 0.15, 0.5 - 0.3 * Math.sin(x / 9 + seed)];
    for (const p of patches) if ((x - p.x) ** 2 + (y - p.y) ** 2 < p.r * p.r) c = p.c;
    if (x > w * 0.4 && x < w * 0.55 && y > h * 0.3 && y < h * 0.6) c = [0.85, 0.62, 0.5];
    const i = (y * w + x) * 4;
    d[i] = c[0] * 255; d[i + 1] = c[1] * 255; d[i + 2] = c[2] * 255; d[i + 3] = 255;
  }
  return { width: w, height: h, data: d, channels: 4 };
}
function look(img) { // a teal/orange, contrasty, warm look
  const d = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < d.length; i += 4) {
    let r = img.data[i] / 255, g = img.data[i + 1] / 255, b = img.data[i + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const k = (v) => Math.min(1, Math.max(0, 0.5 + (v - 0.5) * 1.25));
    r = k(r) + 0.12 * (l - 0.45); g = k(g) + 0.02; b = k(b) - 0.12 * (l - 0.45);
    d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255; d[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: d, channels: 4 };
}
function oklabDistance(a, b) { // mean Oklab distance ×100
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i += 4) {
    const p = GL.linToOklab(GL.toLin(a[i] / 255), GL.toLin(a[i + 1] / 255), GL.toLin(a[i + 2] / 255), [0, 0, 0]);
    const q = GL.linToOklab(GL.toLin(b[i] / 255), GL.toLin(b[i + 1] / 255), GL.toLin(b[i + 2] / 255), [0, 0, 0]);
    s += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); n++;
  }
  return 100 * s / n;
}

// ---------- tests ----------
test('every camera profile decodes its own 18% grey code value back to 0.18', () => {
  for (const [key, p] of Object.entries(PROFILES)) {
    const n = p.t.length - 1, x = p.grey * n, i = Math.floor(x);
    const v = p.t[i] + (p.t[i + 1] - p.t[i]) * (x - i);
    assert.ok(Math.abs(v - 0.18) < 0.004, `${key}: decoded ${v}`);
  }
});

test('profile list includes Rec.709 and all log profiles', () => {
  const keys = GL.listProfiles().map((p) => p.key);
  assert.equal(keys[0], 'rec709');
  assert.equal(keys.length, Object.keys(PROFILES).filter((k) => !PROFILES[k].hidden).length + 1);
  assert.ok(!keys.includes('raw'), 'the internal RAW profile is not offered in the camera list');
});

test('log conversion puts 18% grey at a sensible display level', () => {
  for (const key of Object.keys(PROFILES)) {
    const g = PROFILES[key].grey, out = GL.makeConverter(key)(g, g, g, [0, 0, 0]);
    assert.ok(out[0] > 0.35 && out[0] < 0.55, `${key}: grey → ${out[0]}`);
    assert.ok(Math.abs(out[0] - out[1]) < 0.02 && Math.abs(out[1] - out[2]) < 0.02, `${key}: grey stays neutral`);
  }
});

test('.cube output is well-formed and in range', () => {
  const img = scene(96, 54, 1);
  const m = GL.fit(img, look(scene(96, 54, 2)), { profile: 'rec709' });
  const lut = GL.bakeLut(m, {}, 17);
  const text = GL.toCube(lut, 'test "quoted"');
  const lines = text.trim().split('\n');
  assert.ok(lines.includes('LUT_3D_SIZE 17'));
  assert.ok(lines.some((l) => l.startsWith('TITLE "test quoted"')));
  const rows = lines.filter((l) => /^[0-9.]+ [0-9.]+ [0-9.]+$/.test(l));
  assert.equal(rows.length, 17 ** 3);
  for (const r of rows) for (const v of r.split(' ').map(Number)) assert.ok(v >= 0 && v <= 1);
});

test('matching an image to itself changes almost nothing', () => {
  const img = scene(160, 90, 3);
  const m = GL.fit(img, img, { profile: 'rec709' });
  const out = GL.applyLutToImage(GL.bakeLut(m, { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1 }, 33), img);
  assert.ok(oklabDistance(out, img.data) < 1.5, 'self-match should be near identity');
});

for (const name of ['astronaut', 'coffee', 'chelsea']) {
  test(`same-scene match recovers a known look (${name})`, () => {
    const src = fixture(name), ref = look(src);
    const m = GL.fit(src, ref, { profile: 'rec709' });
    const out = GL.applyLutToImage(GL.bakeLut(m, { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1, skin: 0 }, 33), src);
    const before = oklabDistance(src.data, ref.data), after = oklabDistance(out, ref.data);
    assert.ok(after < before * 0.5, `error ${before.toFixed(2)} → ${after.toFixed(2)}`);
  });
}

test('strength 0 leaves the footage unchanged', () => {
  const src = scene(96, 54, 5);
  const m = GL.fit(src, look(scene(96, 54, 6)), { profile: 'rec709' });
  const out = GL.applyLutToImage(GL.bakeLut(m, { strength: 0 }, 33), src);
  assert.ok(oklabDistance(out, src.data) < 0.3);
});

test('letterbox bars are detected and ignored', () => {
  const img = scene(200, 112, 7);
  for (let y = 0; y < 112; y++) for (let x = 0; x < 200; x++) if (y < 14 || y >= 98) { const i = (y * 200 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 2; }
  const b = GL.detectBars(img);
  assert.equal(b.y0, 14); assert.equal(b.y1, 98); assert.equal(b.x0, 0); assert.equal(b.x1, 200);
});

test('slider definitions cover every default setting', () => {
  const keys = [...GL.SLIDERS.main, ...GL.SLIDERS.advanced].map((d) => d.key);
  for (const k of ['strength', 'scene', 'tone', 'brightness', 'colour', 'palette', 'saturation', 'skin']) {
    assert.ok(keys.includes(k), k);
    assert.ok(k in GL.DEFAULTS, k);
  }
});

// ---------- photo (sRGB) mode ----------
test('sRGB transfer round-trips and matches the standard curve', () => {
  const T = GL.transfer('srgb');
  for (const v of [0, 0.02, 0.04045, 0.2, 0.5, 0.9, 1]) assert.ok(Math.abs(T.toDisp(T.toLin(v)) - v) < 1e-5, String(v));
  assert.ok(Math.abs(T.toLin(0.5) - 0.214041) < 1e-5);
  assert.deepEqual(GL.listDisplays().map((d) => d.key), ['rec709', 'srgb']);
});

test('photo mode: self-match is near identity', () => {
  const img = fixture('coffee');
  const m = GL.fit(img, img, { profile: 'rec709', display: 'srgb' });
  assert.equal(m.display, 'srgb');
  const out = GL.applyLutToImage(GL.bakeLut(m, { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1 }, 33), img);
  assert.ok(oklabDistance(out, img.data) < 1.5);
});

test('photo mode: same-scene match recovers a known look', () => {
  const src = fixture('astronaut'), ref = look(src);
  const m = GL.fit(src, ref, { profile: 'rec709', display: 'srgb' });
  const out = GL.applyLutToImage(GL.bakeLut(m, { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1, skin: 0 }, 33), src);
  assert.ok(oklabDistance(out, ref.data) < oklabDistance(src.data, ref.data) * 0.5);
});

test('photo mode: log footage converts to a sensible sRGB grey', () => {
  const g = PROFILES.slog3_sg3c.grey, out = GL.makeConverter('slog3_sg3c', 0, 'srgb')(g, g, g, [0, 0, 0]);
  assert.ok(out[0] > 0.4 && out[0] < 0.6, String(out[0]));
});

test('fast RGBA LUT path matches the reference trilinear lookup', () => {
  const img = fixture('chelsea');
  const lut = GL.bakeLut(GL.fit(img, look(fixture('coffee')), {}), {}, 33);
  const fast = GL.applyLutToRGBA(lut, new Uint8ClampedArray(img.data));
  const o = [0, 0, 0]; let maxd = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    GL.sampleLut(lut, img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255, o);
    for (let c = 0; c < 3; c++) maxd = Math.max(maxd, Math.abs(fast[i + c] - Math.round(o[c] * 255)));
    assert.equal(fast[i + 3], img.data[i + 3]);
  }
  assert.ok(maxd <= 1, 'max diff ' + maxd);
});

// ---------- camera RAW ----------
function fakeRaw(name, stopsUnder) { // a fixture as a linear 16-bit RAW, underexposed by `stopsUnder`
  const img = fixture(name), T = GL.transfer('srgb'), k = Math.pow(2, -stopsUnder);
  const d = new Uint16Array(img.width * img.height * 3);
  for (let p = 0; p < img.width * img.height; p++) for (let c = 0; c < 3; c++) d[p * 3 + c] = Math.round(T.toLin(img.data[p * 4 + c] / 255) * k * 65535);
  return { width: img.width, height: img.height, data: d };
}

test('RAW encoding round-trips through the raw profile', () => {
  const t = GL.rawEncodeTable(), p = PROFILES.raw, n = p.t.length - 1;
  for (let i = 1; i < 65536; i++) assert.ok(t[i] >= t[i - 1]);
  for (const v of [100, 1000, 6000, 20000, 65535]) {
    const x = t[v] * n, i = Math.floor(x), lin = p.t[i] + (p.t[i + 1] - p.t[i]) * (x - i);
    assert.ok(Math.abs(lin - v / 65535) / (v / 65535) < 0.01, `${v}: ${lin}`);
  }
});

test('RAW auto exposure brightens an underexposed shot', () => {
  const ev = GL.rawAutoExposure(fakeRaw('coffee', 3));
  assert.ok(ev > 1.5 && ev <= 5, String(ev));
});

test('RAW full-resolution grading matches the preview path', () => {
  const raw = fakeRaw('chelsea', 2), table = GL.rawEncodeTable();
  const frame = GL.rawToImage(raw, 1e9, table);
  const m = GL.fit(frame, look(fixture('coffee')), { profile: 'raw', exposure: GL.rawAutoExposure(raw), display: 'srgb' });
  const lut = GL.bakeLut(m, {}, 33);
  const prev = GL.applyLutToImage(lut, frame);
  const rows = new Uint8ClampedArray(raw.width * raw.height * 4), r16 = new Uint16Array(raw.width * raw.height * 3);
  GL.gradeRawRows(lut, raw, table, 0, raw.height, rows, r16);
  let maxd = 0; for (let i = 0; i < rows.length; i++) maxd = Math.max(maxd, Math.abs(rows[i] - prev[i]));
  assert.ok(maxd <= 1, 'max diff ' + maxd);
  assert.ok(Math.abs(r16[300] / 257 - rows[400]) <= 1);
});

test('a display LUT can be baked from a RAW-fitted model', () => {
  const raw = fakeRaw('astronaut', 1), frame = GL.rawToImage(raw, 640);
  const m = GL.fit(frame, look(fixture('coffee')), { profile: 'raw', exposure: 1, display: 'srgb' });
  const id = GL.bakeLut(m, { strength: 0 }, 17, { inputProfile: 'rec709' });
  // strength 0 + display input => identity LUT
  for (let i = 0; i < id.data.length; i += 3) {
    const k = i / 3, r = (k % 17) / 16, g = (Math.floor(k / 17) % 17) / 16, b = Math.floor(k / 289) / 16;
    assert.ok(Math.abs(id.data[i] - r) < 1e-6 && Math.abs(id.data[i + 1] - g) < 1e-6 && Math.abs(id.data[i + 2] - b) < 1e-6);
  }
});

// ---------- Lightroom / Camera Raw profile (.xmp) ----------
import zlib from 'node:zlib';
import crypto from 'node:crypto';
const A85 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?`'|()[]{}@%$#";
function unAdobe85(s) {
  const out = []; let d = [];
  const flush = (n) => { let v = 0; for (let i = d.length - 1; i >= 0; i--) v = v * 85 + d[i]; for (let k = 0; k < n; k++) { out.push(v % 256); v = Math.floor(v / 256); } };
  for (const ch of s) { d.push(A85.indexOf(ch)); if (d.length === 5) { flush(4); d = []; } }
  if (d.length) flush(d.length - 1);
  return Buffer.from(out);
}

test('MD5 matches Node crypto', () => {
  for (const n of [0, 1, 55, 56, 64, 1000, 99999]) {
    const b = crypto.randomBytes(n);
    assert.equal(GL.md5Hex(b), crypto.createHash('md5').update(b).digest('hex').toUpperCase());
  }
});

test('Adobe base-85 round-trips every length', () => {
  for (let n = 0; n < 40; n++) {
    const b = crypto.randomBytes(n);
    assert.deepEqual(unAdobe85(GL.adobe85(b)), b);
  }
});

test('Lightroom profile embeds the LUT exactly', async () => {
  const m = GL.fit(fixture('coffee'), look(fixture('astronaut')), { display: 'srgb' });
  const lut = GL.bakeLut(m, {}, 32, { inputProfile: 'rec709' });
  const xmp = await GL.toAdobeProfile(lut, { name: 'A & B <test>' });
  assert.match(xmp, /crs:PresetType="Look"/);
  assert.match(xmp, />A &amp; B &lt;test&gt;</);
  const id = xmp.match(/crs:RGBTable="([0-9A-F]{32})"/)[1];
  const raw = unAdobe85(xmp.match(new RegExp(`crs:Table_${id}="([^"]+)"`))[1]);
  const block = zlib.inflateSync(raw.subarray(4));
  assert.equal(raw.readUInt32LE(0), block.length);
  assert.equal(crypto.createHash('md5').update(block).digest('hex').toUpperCase(), id);
  assert.deepEqual([block.readUInt32LE(0), block.readUInt32LE(4), block.readUInt32LE(8), block.readUInt32LE(12)], [1, 1, 3, 32]);
  const S = 32, nop = (i) => Math.floor((i * 65535 + 16) / 31);
  let maxd = 0, o = 16;
  for (let r = 0; r < S; r++) for (let g = 0; g < S; g++) for (let b = 0; b < S; b++) {
    const i = ((b * S + g) * S + r) * 3, ref = [nop(r), nop(g), nop(b)];
    for (let c = 0; c < 3; c++) { const v = (block.readUInt16LE(o) + ref[c]) & 0xffff; o += 2; maxd = Math.max(maxd, Math.abs(v / 65535 - lut.data[i + c])); }
  }
  assert.ok(maxd < 2 / 65535, 'max diff ' + maxd); // 16-bit quantisation of float32 LUT values
  assert.deepEqual([block.readUInt32LE(o), block.readUInt32LE(o + 4), block.readUInt32LE(o + 8)], [0, 1, 0]); // sRGB, sRGB curve, clip
  assert.deepEqual([block.readDoubleLE(o + 12), block.readDoubleLE(o + 20)], [0, 2]);
  assert.equal(block.length, o + 28);
});

test('Lightroom profiles refuse tables bigger than 32 points', async () => {
  await assert.rejects(GL.toAdobeProfile(GL.identityLut(33)), /2 to 32/);
});

// ---------- 1.3: several references, LUT repair, quality report, match score ----------
test('several references: order does not matter and each still counts equally', () => {
  const f = fixture('coffee'), a = look(fixture('astronaut')), b = look(fixture('chelsea'));
  const L1 = GL.bakeLut(GL.fit(f, [a, b], {}), {}, 17), L2 = GL.bakeLut(GL.fit(f, [b, a], {}), {}, 17);
  let md = 0; for (let i = 0; i < L1.data.length; i++) md = Math.max(md, Math.abs(L1.data[i] - L2.data[i]));
  assert.ok(md < 0.02, 'max difference ' + md);
  const m = GL.fit(f, [a, b], { weights: [1, 0] }), single = GL.fit(f, a, {});
  assert.equal(m.refCount, 2);
  assert.ok(Math.abs(m.summary.refMeanL - single.summary.refMeanL) < 0.01, 'weight 0 ignores the second still');
});

test('repairMonotone removes planted tone reversals with a minimal change', () => {
  const lut = GL.identityLut(9);
  const at = (r, g, b) => ((b * 9 + g) * 9 + r) * 3;
  lut.data[at(4, 2, 2)] = 0.2; // red output drops at red=4 (should be 0.5)
  const n = GL.repairMonotone(lut);
  assert.ok(n > 0);
  for (let r = 1; r < 9; r++) assert.ok(lut.data[at(r, 2, 2)] >= lut.data[at(r - 1, 2, 2)] - 1e-9);
  assert.equal(lut.data[at(4, 5, 5)], 0.5, 'other lines untouched');
});

test('baked LUTs never reverse tones along their own channel', () => {
  const m = GL.fit(fixture('coffee'), look(fixture('astronaut')), {});
  const lut = GL.bakeLut(m, { strength: 1, palette: 1, saturation: 1.6 }, 33), S = 33, d = lut.data;
  for (let c = 0; c < 3; c++) for (let u = 0; u < S; u++) for (let v = 0; v < S; v++) for (let i = 1; i < S; i++) {
    const idx = (k) => (c === 0 ? (v * S * S + u * S + k) : c === 1 ? (v * S * S + k * S + u) : (k * S * S + v * S + u)) * 3 + c;
    assert.ok(d[idx(i)] >= d[idx(i - 1)] - 1e-6);
  }
});

test('65-point LUTs bake and agree with 33-point ones', () => {
  const img = fixture('chelsea'), m = GL.fit(img, look(fixture('coffee')), {});
  const a = GL.applyLutToImage(GL.bakeLut(m, {}, 33), img), b = GL.applyLutToImage(GL.bakeLut(m, {}, 65), img);
  assert.ok(oklabDistance(a, b) < 0.6, String(oklabDistance(a, b)));
  assert.ok(GL.LUT_SIZES.includes(65));
});

test('quality report: gentle look is clean, extreme look is flagged', () => {
  const m = GL.fit(fixture('coffee'), look(fixture('astronaut')), {});
  const q1 = GL.lutQuality(GL.bakeLut(m, {}, 33), m);
  assert.ok(!q1.warnings.some((w) => w.level === 'warn'), JSON.stringify(q1.warnings));
  const q2 = GL.lutQuality(GL.bakeLut(m, { strength: 1, palette: 1, tone: 1, saturation: 1.8, scene: 1 }, 33), m);
  assert.ok(q2.warnings.some((w) => w.level === 'warn' || w.level === 'info'), JSON.stringify(q2));
});

test('match score: a same-scene match closes most of the gap', () => {
  const src = fixture('astronaut'), m = GL.fit(src, look(src), {});
  const s = GL.matchScore(m, GL.bakeLut(m, { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1, skin: 0 }, 33));
  assert.ok(s.closer > 0.6, JSON.stringify(s));
  const none = GL.matchScore(m, GL.identityLut(17));
  assert.ok(Math.abs(none.closer) < 0.05, 'identity closes nothing');
});

test('soft gamut: saturated colours stay in range and change smoothly', () => {
  const g = GL.buildGrade(GL.fit(fixture('coffee'), look(fixture('astronaut')), {}), { saturation: 2, strength: 1, engine: 'classic' });
  const o = [0, 0, 0]; let prev = null, maxJump = 0;
  for (let k = 0; k <= 100; k++) { // walk from grey to pure red
    const t = k / 100; g(0.5 + 0.5 * t, 0.5 - 0.5 * t, 0.5 - 0.5 * t, o);
    for (const v of o) assert.ok(v >= 0 && v <= 1);
    if (prev) maxJump = Math.max(maxJump, Math.abs(o[0] - prev[0]) + Math.abs(o[1] - prev[1]) + Math.abs(o[2] - prev[2]));
    prev = [...o];
  }
  assert.ok(maxJump < 0.08, 'max step ' + maxJump);
});

test('slider groups list every slider exactly once', () => {
  const all = [...GL.SLIDERS.main, ...GL.SLIDERS.advanced].map((d) => d.key).sort();
  const grouped = GL.SLIDER_GROUPS.flatMap((g) => g.keys).sort();
  assert.deepEqual(grouped, all);
  for (const k of grouped) assert.ok(GL.sliderDef(k));
});

test('new engine: saturated colours stay in range without sudden jumps', () => {
  const g = GL.buildGrade(GL.fit(fixture('coffee'), look(fixture('astronaut')), {}), { saturation: 2, strength: 1 });
  const o = [0, 0, 0]; let prev = null, maxJump = 0;
  for (let k = 0; k <= 100; k++) {
    const t = k / 100; g(0.5 + 0.5 * t, 0.5 - 0.5 * t, 0.5 - 0.5 * t, o);
    for (const v of o) assert.ok(v >= 0 && v <= 1);
    if (prev) maxJump = Math.max(maxJump, Math.abs(o[0] - prev[0]) + Math.abs(o[1] - prev[1]) + Math.abs(o[2] - prev[2]));
    prev = [...o];
  }
  assert.ok(maxJump < 0.1, 'max step ' + maxJump);
});

test('engines: new is the default, Classic is still available and differs', () => {
  assert.equal(GL.DEFAULTS.engine, 'new');
  const m = GL.fit(fixture('coffee'), [look(fixture('astronaut')), look(fixture('chelsea'))], {});
  const a = GL.bakeLut(m, {}, 17), b = GL.bakeLut(m, { engine: 'classic' }, 17);
  let md = 0; for (let i = 0; i < a.data.length; i++) md = Math.max(md, Math.abs(a.data[i] - b.data[i]));
  assert.ok(md > 0.005, 'engines should differ');
});

test('multi reference: a still with a different look is flagged', () => {
  const r = look(fixture('astronaut'));
  assert.equal(GL.fit(fixture('coffee'), r, {}).agreement, null);
  assert.equal(GL.fit(fixture('coffee'), [r, r, r], {}).agreement.outlier, -1);
  const green = (img) => { const d = new Uint8ClampedArray(img.data); for (let i = 0; i < d.length; i += 4) { d[i] *= 0.45; d[i + 2] *= 0.55; d[i + 1] = Math.min(255, d[i + 1] * 1.1 + 12); } return { ...img, data: d }; };
  const a = GL.fit(fixture('coffee'), [r, look(fixture('chelsea')), look(fixture('rocket')), green(fixture('coffee'))], {}).agreement;
  assert.equal(a.outlier, 3, JSON.stringify(a.dist));
});

test('new engine: transport is deterministic', () => {
  const f = fixture('coffee'), r = look(fixture('astronaut'));
  const a = GL.bakeLut(GL.fit(f, r, {}), { palette: 1 }, 17), b = GL.bakeLut(GL.fit(f, r, {}), { palette: 1 }, 17);
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
});

// ---------- 1.5: several footage frames, frame picking, skin detection, subject focus ----------
const oklabDist = (lut, img, truth, mask) => { // mean Oklab distance × 100, optionally only where mask > 127
  const out = GL.applyLutToImage(lut, img), T = GL.transfer('rec709').toLin, p = [0, 0, 0], q = [0, 0, 0];
  let s = 0, n = 0;
  for (let i = 0; i < out.length; i += 4) {
    if (mask && mask[i / 4] < 128) continue;
    GL.linToOklab(T(out[i] / 255), T(out[i + 1] / 255), T(out[i + 2] / 255), p);
    GL.linToOklab(T(truth.data[i] / 255), T(truth.data[i + 1] / 255), T(truth.data[i + 2] / 255), q);
    s += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); n++;
  }
  return 100 * s / n;
};
const solid = (w, h, c) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < d.length; i += 4) { d[i] = c[0] * 255; d[i + 1] = c[1] * 255; d[i + 2] = c[2] * 255; d[i + 3] = 255; } return { width: w, height: h, data: d, channels: 4 }; };

test('several frames: pooled into one model, and the LUT fits all the shots better than one frame does', () => {
  const a = fixture('coffee'), b = fixture('rocket');
  const refs = [look(a), look(b)];
  const pooled = GL.bakeLut(GL.fit([a, b], refs, {}), { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1, skin: 0 }, 33);
  const fromA = GL.bakeLut(GL.fit(a, refs, {}), { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1, skin: 0 }, 33);
  assert.equal(GL.fit([a, b], refs, {}).frameCount, 2);
  const both = (lut) => oklabDist(lut, a, look(a)) + oklabDist(lut, b, look(b));
  assert.ok(both(pooled) < both(fromA), `pooled ${both(pooled).toFixed(2)} vs one frame ${both(fromA).toFixed(2)}`);
});

test('several frames: a frame with weight 0 is ignored', () => {
  const a = fixture('coffee'), r = look(fixture('astronaut'));
  const one = GL.bakeLut(GL.fit(a, r, {}), {}, 17), two = GL.bakeLut(GL.fit([a, fixture('rocket')], r, { frameWeights: [1, 0] }), {}, 17);
  let md = 0; for (let i = 0; i < one.data.length; i++) md = Math.max(md, Math.abs(one.data[i] - two.data[i]));
  assert.ok(md < 0.03, 'max diff ' + md);
});

test('pickFrames: skips black, flat and title frames, keeps different ones, drops repeats', () => {
  const title = solid(64, 36, [0, 0, 0]); for (let y = 15; y < 20; y++) for (let x = 10; x < 54; x++) { const i = (y * 64 + x) * 4; title.data[i] = title.data[i + 1] = title.data[i + 2] = 240; }
  const c = [solid(64, 36, [0.01, 0.01, 0.01]), fixture('coffee'), solid(64, 36, [0.5, 0.5, 0.5]), title, fixture('rocket'), fixture('coffee'), fixture('astronaut')];
  const r = GL.pickFrames(c, 6);
  assert.deepEqual(r.picked, [1, 4, 6], JSON.stringify(r));
  const why = Object.fromEntries(r.skipped.map((s) => [s.index, s.reason]));
  assert.match(why[0], /dark/); assert.match(why[2], /flat/); assert.match(why[3], /title/); assert.match(why[5], /repeats/);
  assert.equal(GL.pickFrames(c, 2).picked.length, 2);
  // frames already in the strip aren't picked again
  assert.deepEqual(GL.pickFrames(c, 6, [fixture('coffee')]).picked, [4, 6]);
});

function skinScene() { // left: skin patch; right: a warm wall of similar hue but darker and stronger
  const w = 120, h = 60, img = scene(w, h, 7), skin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (x < 30 && y > 10 && y < 50) { img.data[i] = 0.85 * 255; img.data[i + 1] = 0.62 * 255; img.data[i + 2] = 0.5 * 255; skin[y * w + x] = 255; }
    if (x > 90 && y > 10 && y < 50) { img.data[i] = 0.62 * 255; img.data[i + 1] = 0.36 * 255; img.data[i + 2] = 0.18 * 255; }
  }
  return { img, skin };
}
test('skin detection: protects the colours that are skin in this footage, not look-alike colours', () => {
  const { img, skin } = skinScene(), ref = look(fixture('astronaut'));
  const masked = GL.fit(img, ref, { frameMasks: [{ skin }] }), plain = GL.fit(img, ref, {});
  assert.ok(masked.skinS && masked.skinS.n > 150 && !masked.skinS.none);
  assert.equal(plain.skinS, null);
  const at = (m, s, c) => { const o = [0, 0, 0]; GL.buildGrade(m, { skin: s })(c[0], c[1], c[2], o); return o; };
  const T = GL.transfer('rec709').toLin, lab = (c) => { const o = [0, 0, 0]; GL.linToOklab(T(c[0]), T(c[1]), T(c[2]), o); return o; };
  const moved = (m, s, c) => { const p = lab(at(m, s, c)), q = lab(c); return Math.hypot(p[1] - q[1], p[2] - q[2]); }; // change of colour (a, b)
  const skinC = [0.85, 0.62, 0.5], wall = [0.62, 0.36, 0.18];
  assert.ok(moved(masked, 1, skinC) < moved(masked, 0, skinC) * 0.75, 'skin should move less with protection');
  const wallDiff = Math.hypot(...at(masked, 1, wall).map((v, i) => v - at(masked, 0, wall)[i]));
  assert.ok(wallDiff < 0.01, 'the wall should be graded as if unprotected, diff ' + wallDiff);
  const wallPlain = Math.hypot(...at(plain, 1, wall).map((v, i) => v - at(plain, 0, wall)[i]));
  assert.ok(wallPlain > wallDiff, 'without detection, the hue rule protects the wall too');
});
test('skin detection: when it finds no skin, skin protection leaves everything to the grade', () => {
  const { img } = skinScene(), ref = look(fixture('astronaut'));
  const m = GL.fit(img, ref, { frameMasks: [{ skin: new Uint8Array(img.width * img.height) }] });
  assert.ok(m.skinS.none);
  const a = GL.bakeLut(m, { skin: 1 }, 9), b = GL.bakeLut(m, { skin: 0 }, 9);
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
});
test('subject focus: the subject matches more closely when it counts more (subject found in both)', () => {
  const a = fixture('coffee'), w = a.width, h = a.height, subj = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x > w * 0.3 && x < w * 0.7 && y > h * 0.25 && y < h * 0.75) subj[y * w + x] = 255;
  const truth = look(a), M = { frameMasks: [{ subject: subj }], refMasks: [{ subject: subj }] };
  const S = { scene: 1, strength: 1, tone: 1, palette: 1, brightness: 1, skin: 0 };
  const err = (focus) => oklabDist(GL.bakeLut(GL.fit(a, truth, Object.assign({ focus }, M)), S, 33), a, truth, subj);
  assert.ok(err(1) < err(0), `focus 1 ${err(1).toFixed(3)} vs 0 ${err(0).toFixed(3)}`);
  // without the subject in the reference, focus does nothing
  const one = GL.bakeLut(GL.fit(a, look(fixture('chelsea')), { frameMasks: [{ subject: subj }], focus: 1 }), {}, 9);
  const none = GL.bakeLut(GL.fit(a, look(fixture('chelsea')), {}), {}, 9);
  assert.deepEqual(Array.from(one.data), Array.from(none.data));
});

// ---------- 1.6: looks (palette templates) ----------
test('templates: 16 built-ins, each with a valid palette and settings', () => {
  const T = GL.listTemplates();
  assert.equal(T.length, 16);
  for (const t of T) {
    assert.ok(t.key && t.name && t.palette.length >= 3, t.key);
    for (const c of t.palette) { assert.match(c.hex, /^#[0-9A-F]{6}$/i); assert.ok(['dominant', 'accent'].includes(c.role)); }
  }
});
test('hex ↔ Oklab round trip, and bad hex codes are refused', () => {
  for (const h of ['#1F4B55', '#E0A060', '#000000', '#FFFFFF']) { const o = GL.hexToOklab(h); assert.equal(GL.oklabToHex(o[0], o[1], o[2]), h); }
  assert.throws(() => GL.hexToOklab('#12345'));
  assert.throws(() => GL.hexToOklab('zzzzzz'));
});
test('palette fit is deterministic and moves colours towards the palette', () => {
  const img = fixture('chelsea'), t = GL.listTemplates().find((x) => x.key === 'teal-orange');
  const a = GL.bakeLut(GL.fit(img, null, { palette: t.palette }), Object.assign({}, GL.DEFAULTS, t.settings), 9);
  const b = GL.bakeLut(GL.fit(img, null, { palette: t.palette }), Object.assign({}, GL.DEFAULTS, t.settings), 9);
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
  const m = GL.fit(img, null, { palette: t.palette });
  const s = GL.matchScore(m, GL.bakeLut(m, Object.assign({}, GL.DEFAULTS, t.settings), 17));
  assert.ok(s.closer > 0.2, 'closer ' + s.closer);
});
test('black and white template gives no colour', () => {
  const img = fixture('coffee'), t = GL.listTemplates().find((x) => x.key === 'mono-contrast');
  const lut = GL.bakeLut(GL.fit(img, null, { palette: t.palette }), Object.assign({}, GL.DEFAULTS, t.settings), 9);
  let worst = 0; const lab = [0, 0, 0];
  for (let i = 0; i < lut.data.length; i += 3) { GL.linToOklab(GL.toLin(lut.data[i]), GL.toLin(lut.data[i + 1]), GL.toLin(lut.data[i + 2]), lab); worst = Math.max(worst, Math.hypot(lab[1], lab[2])); }
  assert.ok(worst < 0.01, 'chroma ' + worst);
});
test('extractPalette: k colours sorted dark to light, two dominant', () => {
  const p = GL.extractPalette(fixture('rocket'), { k: 6 });
  assert.equal(p.length, 6);
  for (let i = 1; i < p.length; i++) assert.ok(GL.hexToOklab(p[i].hex)[0] >= GL.hexToOklab(p[i - 1].hex)[0] - 1e-9);
  assert.equal(p.filter((c) => c.role === 'dominant').length, 2);
  assert.ok(Math.abs(p.reduce((t, c) => t + c.share, 0) - 1) < 1e-6);
});

// ---------- 1.6: per-shot balance ----------
const gainCdl = (g) => ({ slope: g.map((x) => Math.pow(x, 1 / 2.4)), offset: [0, 0, 0], power: [1, 1, 1] });
test('per-shot balance: finds a darker shot and a warmer shot and evens them out', () => {
  const base = codec.downscale(fixture('chelsea'), 320);
  const shots = [[base], [GL.applyCdlToImage(gainCdl([0.6, 0.6, 0.6]), base)], [GL.applyCdlToImage(gainCdl([1.3, 1, 0.75]), base)], [base]];
  const r = GL.balanceShots(shots);
  assert.ok(Math.abs(r.shots[0].stops) < 0.05 && Math.abs(r.shots[3].stops) < 0.05);
  assert.ok(r.shots[1].stops > 0.55 && r.shots[1].stops < 0.9, 'dark ' + r.shots[1].stops);
  assert.ok(r.shots[2].warmth < -0.5, 'warm ' + r.shots[2].warmth);
});
test('per-shot balance: one shot or amount 0 changes nothing', () => {
  const base = codec.downscale(fixture('coffee'), 200), dark = GL.applyCdlToImage(gainCdl([0.5, 0.5, 0.5]), base);
  assert.deepEqual(GL.balanceShots([[base]]).shots[0].cdl.slope, [1, 1, 1]);
  const r = GL.balanceShots([[base], [dark], [base]], { amount: 0 });
  for (const s of r.shots) for (const v of s.cdl.slope) assert.ok(Math.abs(v - 1) < 1e-9);
});
test('per-shot balance: log footage gets offsets, not slopes', () => {
  const base = codec.downscale(fixture('astronaut'), 200);
  const shifted = GL.applyCdlToImage({ slope: [1, 1, 1], offset: [-0.05, -0.05, -0.05], power: [1, 1, 1] }, base);
  const r = GL.balanceShots([[base], [shifted], [base]], { profile: 'slog3_sg3c' });
  assert.deepEqual(r.shots[1].cdl.slope, [1, 1, 1]);
  assert.ok(r.shots[1].cdl.offset.every((v) => v > 0.03 && v < 0.07), r.shots[1].cdl.offset.join(' '));
});
test('composeCdlLut equals the CDL followed by the shared LUT', () => {
  const lut = GL.bakeLut(GL.fit(fixture('coffee'), look(fixture('coffee')), {}), {}, 9), cdl = gainCdl([1.2, 1, 0.8]);
  const c = GL.composeCdlLut(cdl, lut), o = [0, 0, 0], q = [0, 0, 0], p = [0, 0, 0];
  GL.applyCdl(cdl, 0.5, 0.5, 0.5, o); GL.sampleLut(lut, o[0], o[1], o[2], q); GL.sampleLut(c, 0.5, 0.5, 0.5, p);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(p[k] - q[k]) < 1e-6);
});

// ---------- 1.6: automatic camera profile ----------
test('guessProfile: names the log curve from clip metadata, and stays quiet when unsure', () => {
  const g = (m) => GL.guessProfile(m);
  assert.deepEqual([g(['ILCE-7SM3', 'S-Log3', 'S-Gamut3.Cine']).key, g(['ILCE-7SM3', 'S-Log3', 'S-Gamut3.Cine']).confidence], ['slog3_sg3c', 'sure']);
  assert.equal(g(['ILCE_SLog3_SGamut3']).key, 'slog3_sg3');
  assert.equal(g(['Sony', 'slog3']).confidence, 'likely');
  assert.equal(g(['GH5', 'V-Log L']).key, 'vlog');
  assert.equal(g(['Canon EOS C70', 'CLog3']).key, 'clog3');
  assert.equal(g(['ARRI ALEXA Mini', 'LogC']).key, 'logc3');
  assert.equal(g(['iPhone 15 Pro', 'Apple Log']).key, 'applelog');
  assert.equal(g(['A001_C003.braw']).key, 'bmdgen5');
  assert.equal(g(['Rec.709', 'H.264']).key, 'rec709');
  for (const unsure of [['Sony'], ['DJI', 'D-Log M'], ['Gamma: Rec709, recorded in a catalog'], [], null]) assert.equal(g(unsure), null, JSON.stringify(unsure));
  for (const k of ['slog3_sg3c', 'slog3_sg3', 'vlog', 'clog3', 'clog2', 'logc3', 'logc4', 'flog', 'flog2', 'nlog', 'applelog', 'dlog', 'bmdgen5', 'red', 'dwg']) assert.ok(PROFILES[k], k);
});
test('looksLog: flat, grey frames look like log; normal frames do not', () => {
  const img = codec.downscale(fixture('chelsea'), 240);
  assert.equal(GL.looksLog(img), false);
  const flat = { width: img.width, height: img.height, channels: 4, data: new Uint8ClampedArray(img.data.length) };
  for (let i = 0; i < img.data.length; i += 4) {
    const y = (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3;
    for (let c = 0; c < 3; c++) flat.data[i + c] = 95 + 0.4 * (0.35 * img.data[i + c] + 0.65 * y);
    flat.data[i + 3] = 255;
  }
  assert.equal(GL.looksLog(flat), true);
});
