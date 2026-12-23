/*
 * LUTrep core (MIT License) — copies the colour grade of a reference frame onto footage
 * and bakes it into a 3D LUT (.cube).
 *
 * Pipeline per colour:
 *   camera code value --(log decode + gamut matrix + filmic tone map)--> Rec.709 display
 *   --(Oklab)--> tone curve match on L --> per-zone (shadows/mids/highs) colour transfer on a,b
 *   --> skin protection --> gamut map --> Rec.709 display value
 *
 * Works in Node (module.exports) and in the browser (window.LUTrep).
 */
(function (root) {
  'use strict';
  const PROFILES = (root && root.LUTrepProfiles) ||
    ((typeof module !== 'undefined' && module.exports) ? require('./profiles.js') : null);
  if (!PROFILES) throw new Error('LUTrep: load profiles.js before lutrep-core.js');

  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

  // ---------- display transfers ----------
  // Video: Rec.709 / BT.1886 (gamma 2.4). Photo: sRGB (IEC 61966-2-1 piecewise curve).
  const toLin = (v) => (v <= 0 ? 0 : Math.pow(v, 2.4));
  const toDisp = (v) => (v <= 0 ? 0 : Math.pow(v, 1 / 2.4));
  const srgbToLin = (v) => (v <= 0 ? 0 : v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const srgbToDisp = (v) => (v <= 0 ? 0 : v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const TRANSFERS = {
    rec709: { key: 'rec709', label: 'Video (Rec.709)', toLin, toDisp },
    srgb: { key: 'srgb', label: 'Photo (sRGB)', toLin: srgbToLin, toDisp: srgbToDisp },
  };
  const transfer = (display) => TRANSFERS[display] || TRANSFERS.rec709;
  const listDisplays = () => Object.values(TRANSFERS).map((t) => ({ key: t.key, label: t.label }));

  // ---------- Oklab (Björn Ottosson) on linear Rec.709 primaries ----------
  function linToOklab(r, g, b, o) {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    o[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    o[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    o[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return o;
  }
  function oklabToLin(L, a, b, o) {
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.2914855480 * b;
    const l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
    o[0] = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
    o[1] = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
    o[2] = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;
    return o;
  }

  // ---------- camera conversion ----------
  // Filmic display transform (Narkowicz ACES fit, pre-scaled) — maps 18% grey to ~0.44 display.
  function filmic(x) {
    x = (x > 0 ? x : 0) * 0.6;
    const y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    return y > 1 ? 1 : y;
  }

  function listProfiles() {
    const out = [{ key: 'rec709', label: 'Rec.709 / phone / no log' }];
    for (const k of Object.keys(PROFILES)) if (!PROFILES[k].hidden) out.push({ key: k, label: PROFILES[k].label });
    return out;
  }

  /** Returns fn(r,g,b,out) mapping camera code values (0..1) to display values (0..1) in `display` (rec709 | srgb). */
  function makeConverter(key, exposureStops, display) {
    const ev = Math.pow(2, exposureStops || 0);
    const { toLin, toDisp } = transfer(display);
    if (!key || key === 'rec709') {
      if (!exposureStops) return (r, g, b, o) => { o[0] = r; o[1] = g; o[2] = b; return o; };
      return (r, g, b, o) => { o[0] = toDisp(toLin(r) * ev); o[1] = toDisp(toLin(g) * ev); o[2] = toDisp(toLin(b) * ev); return o; };
    }
    const p = PROFILES[key];
    if (!p) throw new Error('Unknown camera profile: ' + key);
    const t = p.t, n = t.length - 1, m = p.m;
    const dec = (v) => {
      const x = clamp(v, 0, 1) * n;
      const i = Math.min(n - 1, Math.floor(x));
      return t[i] + (t[i + 1] - t[i]) * (x - i);
    };
    return (r, g, b, o) => {
      const R = dec(r) * ev, G = dec(g) * ev, B = dec(b) * ev;
      o[0] = toDisp(filmic(m[0] * R + m[1] * G + m[2] * B));
      o[1] = toDisp(filmic(m[3] * R + m[4] * G + m[5] * B));
      o[2] = toDisp(filmic(m[6] * R + m[7] * G + m[8] * B));
      return o;
    };
  }

  // ---------- image helpers ----------
  /**
   * Image = {width, height, data} where data is RGBA (Uint8/Uint8Clamped, 0..255) or
   * Float32Array RGB/RGBA 0..1 (set channels).
   */
  function pixelGetter(img) {
    const ch = img.channels || 4;
    const isFloat = img.data instanceof Float32Array || img.data instanceof Float64Array;
    const s = isFloat ? 1 : img.data instanceof Uint16Array ? 1 / 65535 : 1 / 255;
    return (x, y, o) => {
      const i = (y * img.width + x) * ch;
      o[0] = img.data[i] * s; o[1] = img.data[i + 1] * s; o[2] = img.data[i + 2] * s;
      return o;
    };
  }

  /** Finds letterbox / pillarbox bars (near-black uniform rows/cols) so they don't skew the match. */
  function detectBars(img) {
    const get = pixelGetter(img), px = [0, 0, 0];
    const W = img.width, H = img.height;
    const rowDark = (y) => {
      let sum = 0, mx = 0; const step = Math.max(1, Math.floor(W / 64));
      for (let x = 0; x < W; x += step) { get(x, y, px); const l = (px[0] + px[1] + px[2]) / 3; sum += l; if (l > mx) mx = l; }
      return mx < 0.09 && sum / Math.ceil(W / step) < 0.06;
    };
    const colDark = (x, y0, y1) => {
      let sum = 0, mx = 0, n = 0; const step = Math.max(1, Math.floor((y1 - y0) / 64));
      for (let y = y0; y < y1; y += step) { get(x, y, px); const l = (px[0] + px[1] + px[2]) / 3; sum += l; n++; if (l > mx) mx = l; }
      return mx < 0.09 && sum / n < 0.06;
    };
    let top = 0, bot = H, left = 0, right = W;
    while (top < H * 0.3 && rowDark(top)) top++;
    while (bot > H * 0.7 && rowDark(bot - 1)) bot--;
    while (left < W * 0.3 && colDark(left, top, bot)) left++;
    while (right > W * 0.7 && colDark(right - 1, top, bot)) right--;
    // only treat as bars if they are substantial (> 3% of the frame)
    if (top < H * 0.03) top = 0;
    if (H - bot < H * 0.03) bot = H;
    if (left < W * 0.03) left = 0;
    if (W - right < W * 0.03) right = W;
    return { x0: left, y0: top, x1: right, y1: bot };
  }

  /**
   * Samples up to maxSamples pixels, converts with `convert`, returns Oklab arrays.
   * masks (optional): {skin, subject} Uint8Arrays the size of the image (0..255); each sample then carries
   * its skin and subject values in `sk` and `sj`.
   */
  function sampleOklab(img, convert, maxSamples, toLin, codes, masks) {
    const box = detectBars(img);
    const W = box.x1 - box.x0, H = box.y1 - box.y0;
    const stride = Math.max(1, Math.floor(Math.sqrt((W * H) / (maxSamples || 60000))));
    const get = pixelGetter(img), px = [0, 0, 0], d = [0, 0, 0], lab = [0, 0, 0];
    const Ls = [], As = [], Bs = [], SK = [], SJ = [];
    const mSkin = masks && masks.skin, mSubj = masks && masks.subject;
    for (let y = box.y0; y < box.y1; y += stride) {
      for (let x = box.x0; x < box.x1; x += stride) {
        get(x, y, px);
        if (codes) codes.push(px[0], px[1], px[2]);
        convert(px[0], px[1], px[2], d);
        linToOklab(toLin(d[0]), toLin(d[1]), toLin(d[2]), lab);
        Ls.push(lab[0]); As.push(lab[1]); Bs.push(lab[2]);
        if (mSkin) SK.push(mSkin[y * img.width + x] / 255);
        if (mSubj) SJ.push(mSubj[y * img.width + x] / 255);
      }
    }
    const out = { L: Float64Array.from(Ls), a: Float64Array.from(As), b: Float64Array.from(Bs), bars: box };
    if (mSkin) out.sk = Float32Array.from(SK);
    if (mSubj) out.sj = Float32Array.from(SJ);
    return out;
  }

  // ---------- statistics ----------
  function mean(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i]; return s / arr.length; }
  function std(arr, mu) { let s = 0; for (let i = 0; i < arr.length; i++) { const d = arr[i] - mu; s += d * d; } return Math.sqrt(s / arr.length); }

  /** Empirical CDF as a 1024-bin lookup on L in [0,1]. */
  function buildCdf(L) {
    const N = 1024, h = new Float64Array(N);
    for (let i = 0; i < L.length; i++) h[Math.min(N - 1, Math.max(0, Math.floor(L[i] * N)))]++;
    const c = new Float64Array(N + 1);
    for (let i = 0; i < N; i++) c[i + 1] = c[i] + h[i] / L.length;
    return (l) => { const x = clamp(l, 0, 1) * N; const i = Math.min(N - 1, Math.floor(x)); return lerp(c[i], c[i + 1], x - i); };
  }
  function quantiles(L) {
    const s = Float64Array.from(L).sort();
    return (p) => { const x = clamp(p, 0, 1) * (s.length - 1); const i = Math.floor(x); return i >= s.length - 1 ? s[s.length - 1] : lerp(s[i], s[i + 1], x - i); };
  }

  // ---------- 2x2 linear algebra for MKL colour transfer ----------
  function sym2Eig(a, b, c) { // [[a,b],[b,c]]
    const tr = a + c, det = a * c - b * b, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const l1 = tr / 2 + disc, l2 = tr / 2 - disc;
    let v1x, v1y;
    if (Math.abs(b) > 1e-12) { v1x = l1 - c; v1y = b; } else if (a >= c) { v1x = 1; v1y = 0; } else { v1x = 0; v1y = 1; }
    const n = Math.hypot(v1x, v1y); v1x /= n; v1y /= n;
    return { l1, l2, v1x, v1y, v2x: -v1y, v2y: v1x };
  }
  function symFn(M, f) { // apply scalar function to symmetric 2x2 via eigendecomposition
    const e = sym2Eig(M[0], M[1], M[3]);
    const f1 = f(e.l1), f2 = f(e.l2);
    const a = f1 * e.v1x * e.v1x + f2 * e.v2x * e.v2x;
    const b = f1 * e.v1x * e.v1y + f2 * e.v2x * e.v2y;
    const c = f1 * e.v1y * e.v1y + f2 * e.v2y * e.v2y;
    return [a, b, b, c];
  }
  const mul2 = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3]];

  /** Monge–Kantorovich linear map between two 2D Gaussians, with its stretch limited for stability. */
  function mkl(Cs, Cr, lo, hi) {
    const Cs12 = symFn(Cs, Math.sqrt), Cs_12 = symFn(Cs, (x) => 1 / Math.sqrt(Math.max(x, 1e-12)));
    const mid = symFn(mul2(mul2(Cs12, Cr), Cs12), Math.sqrt);
    let T = mul2(mul2(Cs_12, mid), Cs_12);
    // T is symmetric positive; clamp its eigenvalues
    T = [T[0], (T[1] + T[2]) / 2, (T[1] + T[2]) / 2, T[3]];
    return symFn(T, (x) => clamp(x, lo, hi));
  }

  // ---------- priors: what typical *ungraded* footage looks like ----------
  // Used so a reference's content (a red car, a blue sky) isn't mistaken for its grade.
  const PRIOR = { muL: 0.5, sdL: 0.2, ma: 0.02, mb: 0.02, C: [0.035 * 0.035, 0, 0, 0.035 * 0.035], ta: 0.0, tb: 0.01, medC: 0.045 };
  function erf(x) { // Abramowitz–Stegun 7.1.26
    const t = 1 / (1 + 0.3275911 * Math.abs(x));
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return x >= 0 ? y : -y;
  }
  function erfinv(y) { // Giles' approximation, enough for quantile anchors
    const w = -Math.log((1 - y) * (1 + y)); let x;
    if (w < 5) { const t = w - 2.5; x = 2.81022636e-08; for (const c of [3.43273939e-07, -3.5233877e-06, -4.39150654e-06, 0.00021858087, -0.00125372503, -0.00417768164, 0.246640727, 1.50140941]) x = c + x * t; }
    else { const t = Math.sqrt(w) - 3; x = -0.000200214257; for (const c of [0.000100950558, 0.00134934322, -0.00367342844, 0.00573950773, -0.0076224613, 0.00943887047, 1.00167406, 2.83297682]) x = c + x * t; }
    return x * y;
  }
  const priorCdf = (L) => 0.5 * (1 + erf((L - PRIOR.muL) / (PRIOR.sdL * Math.SQRT2)));

  // ---------- fitting ----------
  const ZONES = [0.12, 0.5, 0.88];
  function zoneWeights(p, w) {
    let s = 0;
    for (let z = 0; z < 3; z++) { const d = (p - ZONES[z]) / 0.24; w[z] = Math.exp(-d * d); s += w[z]; }
    for (let z = 0; z < 3; z++) w[z] /= s;
    return w;
  }

  function zoneStats(S, cdf) {
    const st = [0, 1, 2].map(() => ({ w: 0, ma: 0, mb: 0, caa: 0, cab: 0, cbb: 0 }));
    const w = [0, 0, 0];
    for (let i = 0; i < S.L.length; i++) {
      zoneWeights(cdf(S.L[i]), w);
      for (let z = 0; z < 3; z++) { const q = st[z]; q.w += w[z]; q.ma += w[z] * S.a[i]; q.mb += w[z] * S.b[i]; }
    }
    for (const q of st) { q.ma /= q.w; q.mb /= q.w; }
    for (let i = 0; i < S.L.length; i++) {
      zoneWeights(cdf(S.L[i]), w);
      for (let z = 0; z < 3; z++) {
        const q = st[z], da = S.a[i] - q.ma, db = S.b[i] - q.mb;
        q.caa += w[z] * da * da; q.cab += w[z] * da * db; q.cbb += w[z] * db * db;
      }
    }
    const eps = 1e-5;
    return st.map((q) => ({ ma: q.ma, mb: q.mb, C: [q.caa / q.w + eps, q.cab / q.w, q.cab / q.w, q.cbb / q.w + eps] }));
  }

  /** Per-zone tint estimated from the least colourful pixels (likely neutral objects) — robust to content. */
  function neutralTints(S, cdf) {
    const buckets = [[], [], []], w = [0, 0, 0];
    for (let i = 0; i < S.L.length; i++) {
      zoneWeights(cdf(S.L[i]), w);
      const z = w[0] > w[1] ? (w[0] > w[2] ? 0 : 2) : (w[1] > w[2] ? 1 : 2);
      buckets[z].push(i);
    }
    const allC = Float64Array.from(S.a, (a, i) => Math.hypot(a, S.b[i])).sort();
    const medC = allC[Math.floor(allC.length / 2)];
    return {
      medC,
      tints: buckets.map((idx) => {
        if (idx.length < 20) return { a: 0, b: 0 };
        const c = idx.map((i) => [Math.hypot(S.a[i], S.b[i]), i]).sort((x, y) => x[0] - y[0]);
        const n = Math.max(10, Math.floor(c.length * 0.3));
        let sa = 0, sb = 0;
        for (let k = 0; k < n; k++) { sa += S.a[c[k][1]]; sb += S.b[c[k][1]]; }
        return { a: sa / n, b: sb / n };
      }),
    };
  }

  /**
   * Fits a grade model.
   * @param frame  footage frame image (camera code values), or an array of frames from several shots: they are
   *               pooled (each counts equally, or by opts.frameWeights) so one LUT fits them all
   * @param ref    reference image (display-referred, e.g. a film screenshot), or an array of stills
   * @param opts   {profile, exposure, display, weights (per still), frameWeights,
   *               frameMasks / refMasks: per image {skin, subject} masks (see sampleOklab) or null,
   *               focus: 0..1, how much more the subject counts than the rest of the picture}
   */
  function fit(frame, ref, opts) {
    opts = opts || {};
    const display = transfer(opts.display).key;
    const convert = makeConverter(opts.profile, opts.exposure, display);
    const frames = Array.isArray(frame) ? frame : [frame];
    // subject focus needs the subject found on both sides, or the footage's statistics would be skewed against the reference's
    const hasSubj = (ms) => !!ms && ms.some((m) => m && m.subject);
    const focus = hasSubj(opts.frameMasks) && hasSubj(opts.refMasks) ? clamp(+opts.focus || 0, 0, 1) : 0;
    const S = samplePool(frames, opts.frameWeights, convert, transfer(display).toLin, opts.frameMasks, focus, true);
    const refs = Array.isArray(ref) ? ref : [ref], convR = makeConverter('rec709', 0, display), toLR = transfer(display).toLin;
    // 1.6: a palette (colour template) stands in for reference stills
    const R = opts.palette ? paletteSamples(opts.palette, display, opts.paletteSpread) : samplePool(refs, opts.weights, convR, toLR, opts.refMasks, focus, false);
    if (!R.bars) R.bars = S.bars;
    const cdfS = buildCdf(S.L), cdfR = buildCdf(R.L);
    const qS = quantiles(S.L), qR = quantiles(R.L);
    const muS = mean(S.L), muR = mean(R.L);
    const sdS = std(S.L, muS), sdR = std(R.L, muR);
    const model = {
      profile: opts.profile || 'rec709', exposure: opts.exposure || 0, display,
      cdfS, qR, qS, muS, muR, sdS, sdR,
      zS: zoneStats(S, cdfS), zR: zoneStats(R, cdfR),
      nS: neutralTints(S, cdfS), nR: neutralTints(R, cdfR),
      bars: R.bars, refCount: R.count, frameCount: S.count,
      score: scoreSamples(S.codes, R),
      // 1.4 engine: each still's own statistics (for consensus) and colour samples (for transport)
      perRef: R.each.map((e) => { const c = buildCdf(e.S.L); return { weight: e.weight, q: quantiles(e.S.L), n: neutralTints(e.S, c) }; }),
      otS: subsample3([S.L, S.a, S.b], OT_N), otR: subsample3([R.L, R.a, R.b], OT_N),
      // 1.5: skin found by skin detection (null = detection not run; {none:true} = run, no skin in the pictures)
      skinS: S.skin, skinR: R.skin,
      summary: { srcMeanL: muS, refMeanL: muR, srcContrast: sdS, refContrast: sdR },
    };
    model.agreement = refAgreement(model.perRef); // flags a still whose look differs from the others (null for one)
    return model;
  }

  // ---------- 1.6: colour palettes (templates) ----------
  // A palette is a few colours, darkest to lightest, each {hex, role: 'dominant' | 'accent', share?}. LUTrep turns it
  // into a cloud of colour samples (dominant colours count more) and matches to that cloud exactly as it would to a
  // reference still, so tone, transport, skin protection and the safety steps all apply unchanged.
  const hexToRgb = (hex) => { const h = String(hex).replace('#', '').trim(); const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h; const n = parseInt(v, 16); if (!/^[0-9a-f]{6}$/i.test(v) || isNaN(n)) throw new Error('LUTrep: bad colour ' + hex); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  /** A palette colour in Oklab, read as a display-referred pixel (like a reference still). */
  function hexToOklab(hex, display) {
    const T = transfer(display).toLin, c = hexToRgb(hex), o = [0, 0, 0];
    return linToOklab(T(c[0]), T(c[1]), T(c[2]), o);
  }
  function oklabToHex(L, a, b, display) {
    const D = transfer(display).toDisp, o = [0, 0, 0];
    oklabToLin(L, a, b, o);
    return rgbToHex(D(clamp(o[0], 0, 1)), D(clamp(o[1], 0, 1)), D(clamp(o[2], 0, 1)));
  }
  /** Deterministic pseudo-random numbers (same palette → same LUT, every time). */
  function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
  function gauss(r) { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  const PALETTE_SPREAD = { L: 0.08, ab: 0.02 }; // tuned on the test set (palettes extracted from graded stills)
  const ROLE_SHARE = { dominant: 0.3, accent: 0.1 };
  /**
   * Built-in colour templates: our own palettes, darkest colour first, each with its share of the picture.
   * `settings` are slider values the look needs (e.g. no saturation for black and white).
   */
  const TEMPLATE_DEFS = [
    ['teal-orange', 'Teal and orange', 'Cool shadows, warm skin and highlights', '0E1A20:20 1F4B55:20 3E7C83:15 A0603A:20 E0A77A:15 F2DCC4:10'],
    ['warm-film', 'Warm film fade', 'Lifted blacks, soft contrast, warm cast', '2A2420:15 5B4A3E:20 8C7560:25 B79A7C:20 E2CDB0:20'],
    ['golden-hour', 'Golden hour', 'Warm, soft, glowing highlights', '2B1A0E:15 6B3E1C:20 B26F33:25 E3A55E:20 F7DDB0:20'],
    ['autumn', 'Autumn', 'Rust, amber and deep browns', '1E0F06:20 5C2A0C:20 9A4E17:25 D08A2E:20 EFCF97:15'],
    ['earthy-olive', 'Earthy olive', 'Olive shadows, warm stone highlights', '1E1C12:20 4A4630:25 7A7350:20 A89C78:20 DCD6C4:15'],
    ['moody-green', 'Moody green', 'Green-cyan shadows, darker mids', '0A1410:25 1C3328:25 3E5A48:20 7A8A6E:15 C9CFB8:15'],
    ['cold-morning', 'Cold morning', 'Clean blues, cool and calm', '0E1620:20 2C4258:20 5F7F99:25 A3BCCD:20 E4EDF2:15'],
    ['deep-teal-night', 'Deep teal night', 'Dark teal with a touch of amber', '050D10:30 0F2E33:25 1E5257:20 4F7E7A:12 C98A3D:5 B5C9C2:8'],
    ['neon-night', 'Neon night', 'Magenta and cyan, deep blacks', '08060F:30 1A1440:20 5A1E6E:15 D02C7A:10 1FB6C9:10 E6E0F0:15'],
    ['dusty-rose', 'Dusty rose', 'Muted pinks, soft and warm', '2A1A1C:15 6B4448:20 A9787A:25 D9AEA8:25 F3E1DC:15'],
    ['pastel', 'Pastel', 'Lifted, airy, soft colours', '6E6470:15 A59AAE:20 D6C3CF:25 F1D9D2:20 DDE8EE:20'],
    ['clean-commercial', 'Clean commercial', 'Bright and natural, a little extra colour', '16181B:15 50565E:20 9AA3AB:20 F2F1EC:25 3D7FC1:10 D9A07E:10', { saturation: 1.1 }],
    ['muted-doc', 'Muted documentary', 'Natural, lower saturation, gentle curve', '1A1A18:20 4A4740:25 7E7A6E:25 B3AD9C:20 DED8C8:10', { saturation: 0.85 }],
    ['bleach-bypass', 'Bleach bypass', 'Low saturation, hard contrast, silvery', '121314:20 3C3F40:25 6E7271:25 A7AAA6:20 E4E5E1:10', { saturation: 0.6 }],
    ['red-accent', 'Red accent', 'Neutral base with one strong red', '111111:25 3D3D3D:25 858585:25 D0D0D0:17 B3202A:8', { saturation: 0.8 }],
    ['mono-contrast', 'Black and white', 'Mono with a strong curve', '050505:25 2E2E2E:20 7A7A7A:20 C4C4C4:20 FAFAFA:15', { saturation: 0, skin: 0 }],
  ];
  /** Gives a palette its roles: the two colours with the largest shares are dominant, the rest accents. */
  function withRoles(cols) {
    const dom = cols.slice().sort((x, y) => y.share - x.share).slice(0, 2);
    return cols.map((c) => Object.assign({}, c, { role: dom.includes(c) ? 'dominant' : 'accent' }));
  }
  /** Slider values every template starts from: a template is a whole look, so it applies fully and more strongly. */
  const TEMPLATE_BASE = { strength: 1, palette: 0.7, scene: 0.35, tone: 0.8 };
  const TEMPLATES = TEMPLATE_DEFS.map(([key, name, blurb, cols, settings]) => ({
    key, name, blurb, settings: Object.assign({}, TEMPLATE_BASE, settings || {}),
    palette: withRoles(cols.split(' ').map((c) => { const [h, w] = c.split(':'); return { hex: '#' + h, share: +w / 100 }; })),
  }));
  const listTemplates = () => TEMPLATES.map((t) => ({ key: t.key, name: t.name, blurb: t.blurb, settings: Object.assign({}, t.settings), palette: t.palette.map((c) => Object.assign({}, c)) }));

  /** The sample cloud for a palette, shaped like samplePool's result. */
  function paletteSamples(palette, display, spread) {
    const SP = Object.assign({}, PALETTE_SPREAD, spread || {});
    if (!Array.isArray(palette) || !palette.length) throw new Error('LUTrep: empty palette');
    // a colour counts by its share of the picture; without one, a dominant colour counts more than an accent
    const cols = palette.map((p) => { const o = hexToOklab(p.hex, display); return { L: o[0], a: o[1], b: o[2], w: p.share > 0 ? p.share : (p.role === 'accent' ? ROLE_SHARE.accent : ROLE_SHARE.dominant) }; });
    const wsum = cols.reduce((t, c) => t + c.w, 0), N = 24000, r = rng(1606);
    const L = [], A = [], B = [];
    for (const c of cols) {
      const n = Math.max(200, Math.round(N * c.w / wsum));
      const sab = SP.ab * (0.6 + 4 * Math.hypot(c.a, c.b)); // saturated colours spread a little more
      for (let i = 0; i < n; i++) { L.push(clamp(c.L + SP.L * gauss(r), 0, 1)); A.push(c.a + sab * gauss(r)); B.push(c.b + sab * gauss(r)); }
    }
    const S = { L: Float64Array.from(L), a: Float64Array.from(A), b: Float64Array.from(B) };
    return Object.assign(S, { codes: null, bars: null, count: 1, each: [{ S, weight: 1 }], skin: null, palette: true });
  }
  /**
   * Extracts a palette from reference stills: k colours (k-means in Oklab, the same start every time), darkest
   * first. The two colours covering the most of the picture are dominant, the rest accents.
   */
  function extractPalette(imgs, opts) {
    opts = opts || {};
    const k = clamp(Math.round(opts.k || 6), 2, 10), display = transfer(opts.display).key;
    const R = samplePool(Array.isArray(imgs) ? imgs : [imgs], opts.weights, makeConverter('rec709', 0, display), transfer(display).toLin, null, 0, false);
    const flat = subsample3([R.L, R.a, R.b], 6000), n = flat.length / 3, wL = 0.7; // lightness counts a little less than colour
    const P = [0, 1, 2].map((c) => Float64Array.from({ length: n }, (_, i) => flat[i * 3 + c]));
    const d2 = (i, c) => { const dl = (P[0][i] - c[0]) * wL, da = P[1][i] - c[1], db = P[2][i] - c[2]; return dl * dl + da * da + db * db; };
    const r = rng(42), C = [[P[0][0], P[1][0], P[2][0]]], dist = new Float64Array(n).fill(Infinity);
    while (C.length < k) { // k-means++ start
      let tot = 0; for (let i = 0; i < n; i++) { dist[i] = Math.min(dist[i], d2(i, C[C.length - 1])); tot += dist[i]; }
      let t = r() * tot, j = 0; while (j < n - 1 && (t -= dist[j]) > 0) j++;
      C.push([P[0][j], P[1][j], P[2][j]]);
    }
    const lab = new Int32Array(n);
    for (let it = 0; it < 20; it++) {
      for (let i = 0; i < n; i++) { let best = 0, bd = Infinity; for (let c = 0; c < k; c++) { const v = d2(i, C[c]); if (v < bd) { bd = v; best = c; } } lab[i] = best; }
      const acc = C.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < n; i++) { const q = acc[lab[i]]; q[0] += P[0][i]; q[1] += P[1][i]; q[2] += P[2][i]; q[3]++; }
      acc.forEach((q, c) => { if (q[3]) C[c] = [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; });
    }
    const counts = new Array(k).fill(0); for (let i = 0; i < n; i++) counts[lab[i]]++;
    let pal = C.map((c, i) => ({ L: c[0], a: c[1], b: c[2], share: counts[i] / n })).filter((c) => c.share > 0.01);
    pal.sort((x, y) => x.L - y.L);
    return withRoles(pal.map((c) => ({ hex: oklabToHex(c.L, c.a, c.b, display), share: +c.share.toFixed(3) })));
  }

  /** Back-compat helper (1.3+): pools reference stills. */
  function sampleRefs(refs, weights, display) {
    return samplePool(refs, weights, makeConverter('rec709', 0, display), transfer(display).toLin, null, 0, false);
  }

  /**
   * Samples several images into one pool. Each image gets a share of the samples in proportion to its weight
   * (equal by default), so a large image doesn't outvote a small one. For reference stills, what they have in
   * common (the grade) is reinforced; for footage frames, the LUT is fitted to all the shots at once.
   * With subject masks and focus > 0, subject pixels are counted up to 4× as often as the rest.
   * With skin masks, the skin samples are summarised in `skin` (see skinStats).
   */
  function samplePool(imgs, weights, conv, toL, masks, focus, wantCodes) {
    if (!imgs.length || !imgs[0]) throw new Error('LUTrep: no image');
    const w = imgs.map((_, i) => Math.max(0, weights && weights[i] != null ? +weights[i] : 1));
    const wsum = w.reduce((a, b) => a + b, 0) || imgs.length;
    const L = [], A = [], B = [], codes = wantCodes ? [] : null, each = [];
    const skL = [], skA = [], skB = [];
    let bars = null, skinRun = false;
    imgs.forEach((img, i) => {
      if (!w[i] && wsum) return;
      const m = masks && masks[i];
      const n = Math.max(2000, Math.round(60000 * (w[i] || 1) / wsum));
      const c = wantCodes ? [] : null;
      const r = sampleOklab(img, conv, Math.max(n, 20000), toL, c, m);
      if (!bars) bars = r.bars;
      if (r.sk) {
        skinRun = true;
        for (let j = 0; j < r.sk.length; j++) if (r.sk[j] > 0.6) { skL.push(r.L[j]); skA.push(r.a[j]); skB.push(r.b[j]); }
      }
      // subject focus: repeat subject samples (deterministically) so they count more
      let idx = null;
      if (r.sj && focus > 0) {
        idx = [];
        for (let j = 0; j < r.L.length; j++) {
          const rep = 1 + 3 * focus * r.sj[j], whole = Math.floor(rep), frac = rep - whole;
          for (let t = 0; t < whole; t++) idx.push(j);
          if (frac > ((j * 0.6180339887) % 1)) idx.push(j);
        }
      }
      const len = idx ? idx.length : r.L.length;
      // trim to the share so each image counts as intended, whatever its size
      const k = Math.min(len, n), step = len / k, from = L.length;
      for (let j = 0; j < k; j++) {
        let q = Math.floor(j * step); if (idx) q = idx[q];
        L.push(r.L[q]); A.push(r.a[q]); B.push(r.b[q]);
        if (codes) codes.push(c[q * 3], c[q * 3 + 1], c[q * 3 + 2]);
      }
      // each image's own samples, as weighted (for consensus between stills); the full sample when not weighted
      each.push({ S: idx ? { L: Float64Array.from(L.slice(from)), a: Float64Array.from(A.slice(from)), b: Float64Array.from(B.slice(from)) } : r, weight: w[i] || 1 });
    });
    return {
      L: Float64Array.from(L), a: Float64Array.from(A), b: Float64Array.from(B), codes, bars, count: imgs.length, each,
      skin: skinRun ? skinStats(skL, skA, skB) : null,
    };
  }

  /** Mean and spread of the detected skin colours (Oklab). {none: true} when too little skin was found. */
  function skinStats(L, A, B) {
    const n = L.length;
    if (n < 150) return { none: true };
    const ml = mean(L), ma = mean(A), mb = mean(B);
    let caa = 0, cab = 0, cbb = 0;
    for (let i = 0; i < n; i++) { const da = A[i] - ma, db = B[i] - mb; caa += da * da; cab += da * db; cbb += db * db; }
    const sdL = std(L, ml);
    // a floor on the spread: a few pixels of very even skin mustn't make the protection pin-sharp
    const f = 0.012 * 0.012;
    return { n, L: ml, sdL: Math.max(sdL, 0.06), a: ma, b: mb, C: [caa / n + f, cab / n, cab / n, cbb / n + f] };
  }

  /**
   * Picks up to n frames that together describe a video well, from candidate frames (small images, any order):
   * skips black, faded and nearly flat frames and title cards, then chooses frames that differ most from each
   * other (in brightness, contrast and colour). `have`: frames already chosen (not returned; new picks avoid
   * repeating them). Returns {picked: [indices], skipped: [{index, reason}]}.
   */
  function pickFrames(cands, n, have) {
    n = n || 6;
    const T = transfer('rec709').toLin, lab = [0, 0, 0], px = [0, 0, 0];
    const feats = [], skipped = [], anchors = [];
    const feature = (img) => {
      const get = pixelGetter(img), step = Math.max(1, Math.floor(Math.sqrt(img.width * img.height / 4000)));
      const Ls = [], As = [], Bs = []; let dark = 0;
      for (let y = 0; y < img.height; y += step) for (let x = 0; x < img.width; x += step) {
        get(x, y, px); linToOklab(T(px[0]), T(px[1]), T(px[2]), lab);
        Ls.push(lab[0]); As.push(lab[1]); Bs.push(lab[2]); if (lab[0] < 0.12) dark++;
      }
      const mL = mean(Ls), sL = std(Ls, mL), darkFrac = dark / Ls.length;
      const ma = mean(As), mb = mean(Bs), sa = std(As, ma), sb = std(Bs, mb);
      let reason = null;
      if (darkFrac > 0.75 && sL > 0.08) reason = 'title card';
      else if (mL < 0.1 || (mL < 0.18 && sL < 0.05)) reason = 'too dark';
      else if (sL < 0.025 && Math.hypot(sa, sb) < 0.01) reason = 'flat';
      return { reason, f: [mL, sL, ma * 3, mb * 3, (sa + sb) * 2], info: sL + sa + sb };
    };
    for (const img of have || []) if (img) { const q = feature(img); if (!q.reason) anchors.push(q); }
    cands.forEach((img, i) => {
      if (!img) { skipped.push({ index: i, reason: 'unreadable' }); return; }
      const q = feature(img);
      if (q.reason) skipped.push({ index: i, reason: q.reason }); else feats.push(Object.assign(q, { i }));
    });
    if (!feats.length) return { picked: [], skipped };
    const dist = (p, q) => Math.hypot(...p.f.map((v, k) => v - q.f[k]));
    const SAME = 0.015; // closer than this = the same shot, as far as the LUT is concerned
    // start from the most varied frame (unless frames are already chosen), then repeatedly add the frame least
    // like everything chosen so far
    const chosen = anchors.slice(), picked = [];
    if (!chosen.length) { const first = feats.reduce((a, b) => (b.info > a.info ? b : a)); chosen.push(first); picked.push(first); }
    while (picked.length < n) {
      let best = null, bd = -1;
      for (const c of feats) {
        if (chosen.includes(c)) continue;
        const d = Math.min(...chosen.map((p) => dist(p, c)));
        if (d > bd) { bd = d; best = c; }
      }
      if (!best || bd < SAME) break; // the rest repeat what's already chosen
      chosen.push(best); picked.push(best);
    }
    for (const c of feats) if (!picked.includes(c)) skipped.push({ index: c.i, reason: 'repeats another frame' });
    return { picked: picked.map((p) => p.i).sort((a, b) => a - b), skipped: skipped.sort((a, b) => a.index - b.index) };
  }

  // ---------- 1.4 engine: consensus, transport, hue sectors ----------
  const OT_N = 4000;
  /** Weighted median: robust "what most stills agree on". */
  function wmedian(vals, ws) {
    const idx = vals.map((_, i) => i).sort((i, j) => vals[i] - vals[j]);
    const tot = ws.reduce((a, b) => a + b, 0); let acc = 0;
    for (const i of idx) { acc += ws[i]; if (acc >= tot / 2) return vals[i]; }
    return vals[idx[idx.length - 1]];
  }
  /**
   * How closely several stills agree on their grade (0 = not at all, 1 = identical), from their neutral tints and
   * saturation. Content varies between stills; a deliberate grade doesn't.
   */
  /**
   * Finds a still that doesn't share the others' look: its neutral tints and saturation sit far from the
   * consensus. (A general "how much do they agree" score isn't reported: on the test set, stills with the same
   * grade but different content spread as much as ungraded photos, so it would mislead.) Returns {outlier, dist}.
   */
  function refAgreement(perRef) {
    if (perRef.length < 2) return null;
    const ws = perRef.map((r) => r.weight);
    const cons = [0, 1, 2].map((z) => ({ a: wmedian(perRef.map((r) => r.n.tints[z].a), ws), b: wmedian(perRef.map((r) => r.n.tints[z].b), ws) }));
    const cC = wmedian(perRef.map((r) => r.n.medC), ws);
    const dist = perRef.map((r) => {
      let d = 0; for (let z = 0; z < 3; z++) d += Math.hypot(r.n.tints[z].a - cons[z].a, r.n.tints[z].b - cons[z].b) / 3;
      return d + 0.5 * Math.abs(r.n.medC - cC);
    });
    const sorted = [...dist].sort((x, y) => x - y), med = sorted[Math.floor((sorted.length - 1) / 2)];
    let outlier = -1;
    if (perRef.length >= 3) dist.forEach((d, i) => { if (d > 0.06 && d > 2.2 * med && (outlier < 0 || d > dist[outlier])) outlier = i; });
    return { outlier, dist };
  }
  /** Deterministic pseudo-random rotations for sliced transport. */
  function rotations(n, seed) {
    let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const out = [];
    for (let i = 0; i < n; i++) {
      // random orthonormal basis via Gram-Schmidt on gaussian-ish vectors
      const g = () => { let u = 0; for (let k = 0; k < 6; k++) u += rnd(); return u - 3; };
      const v1 = [g(), g(), g()], n1 = Math.hypot(...v1); v1.forEach((x, j) => { v1[j] = x / n1; });
      let v2 = [g(), g(), g()]; const d = v2[0] * v1[0] + v2[1] * v1[1] + v2[2] * v1[2];
      v2 = v2.map((x, j) => x - d * v1[j]); const n2 = Math.hypot(...v2); v2 = v2.map((x) => x / n2);
      const v3 = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
      out.push([v1, v2, v3]);
    }
    return out;
  }
  const OT_ROT = rotations(24, 1234);
  /**
   * Sliced optimal transport (Pitié's iterative distribution transfer): moves the frame's colour cloud until
   * every 1-D projection matches the reference's. Returns the moved copy of src.
   */
  function slicedTransport(src, dst) {
    const n = src.length / 3, m = dst.length / 3, X = Float64Array.from(src);
    const px = new Float64Array(n), py = new Float64Array(m), order = new Uint32Array(n);
    for (const basis of OT_ROT) for (const d of basis) {
      for (let i = 0; i < n; i++) px[i] = X[i * 3] * d[0] + X[i * 3 + 1] * d[1] + X[i * 3 + 2] * d[2];
      for (let i = 0; i < m; i++) py[i] = dst[i * 3] * d[0] + dst[i * 3 + 1] * d[1] + dst[i * 3 + 2] * d[2];
      py.sort();
      for (let i = 0; i < n; i++) order[i] = i;
      order.sort((i, j) => px[i] - px[j]);
      for (let r = 0; r < n; r++) {
        const i = order[r], t = ((r + 0.5) / n) * (m - 1), k = Math.min(m - 2, Math.floor(t));
        const target = lerp(py[k], py[k + 1], t - k), delta = target - px[i];
        X[i * 3] += delta * d[0]; X[i * 3 + 1] += delta * d[1]; X[i * 3 + 2] += delta * d[2];
      }
    }
    return X;
  }
  /**
   * Turns per-sample colour moves into a smooth field over Oklab (normalised convolution on a lattice):
   * colours near many samples follow them; colours the frame never showed get little or no move.
   * `tau` damps large moves, which are more likely content differences than grade.
   */
  const FG = { nL: 12, nA: 28, a0: -0.35, a1: 0.35 };
  function transportField(S, moved, tau, kScale) {
    const { nL, nA } = FG, size = nL * nA * nA, W = new Float64Array(size), DA = new Float64Array(size), DB = new Float64Array(size);
    const n = S.length / 3, toI = (a) => (a - FG.a0) / (FG.a1 - FG.a0) * (nA - 1);
    for (let i = 0; i < n; i++) {
      const L = S[i * 3], a = S[i * 3 + 1], b = S[i * 3 + 2];
      let da = moved[i * 3 + 1] - a, db = moved[i * 3 + 2] - b;
      const mag = Math.hypot(da, db), damp = 1 / Math.sqrt(1 + (mag / tau) * (mag / tau));
      da *= damp; db *= damp;
      const x = clamp(L, 0, 1) * (nL - 1), y = clamp(toI(a), 0, nA - 1), z = clamp(toI(b), 0, nA - 1);
      const x0 = Math.min(nL - 2, Math.floor(x)), y0 = Math.min(nA - 2, Math.floor(y)), z0 = Math.min(nA - 2, Math.floor(z));
      const fx = x - x0, fy = y - y0, fz = z - z0;
      for (let c = 0; c < 8; c++) {
        const ix = x0 + (c & 1), iy = y0 + ((c >> 1) & 1), iz = z0 + ((c >> 2) & 1);
        const w = ((c & 1) ? fx : 1 - fx) * (((c >> 1) & 1) ? fy : 1 - fy) * (((c >> 2) & 1) ? fz : 1 - fz);
        const j = (ix * nA + iy) * nA + iz; W[j] += w; DA[j] += w * da; DB[j] += w * db;
      }
    }
    const blur = (F) => { // separable [1 4 6 4 1] along each axis, twice
      const k = [1, 4, 6, 4, 1], dims = [nL, nA, nA], str = [nA * nA, nA, 1];
      for (let pass = 0; pass < 2; pass++) for (let ax = 0; ax < 3; ax++) {
        const G = new Float64Array(size);
        for (let j = 0; j < size; j++) {
          const pos = ax === 0 ? Math.floor(j / (nA * nA)) : ax === 1 ? Math.floor(j / nA) % nA : j % nA;
          let s = 0, ws = 0;
          for (let t = -2; t <= 2; t++) { const q = pos + t; if (q < 0 || q >= dims[ax]) continue; s += k[t + 2] * F[j + t * str[ax]]; ws += k[t + 2]; }
          G[j] = s / ws;
        }
        F.set(G);
      }
    };
    blur(W); blur(DA); blur(DB);
    const K = (kScale == null ? 0.15 : kScale) * n / size + 1e-6; // regions with few samples fall back to "no move"
    const FA = new Float32Array(size), FB = new Float32Array(size);
    for (let j = 0; j < size; j++) { FA[j] = DA[j] / (W[j] + K); FB[j] = DB[j] / (W[j] + K); }
    return function (L, a, b, out) {
      const x = clamp(L, 0, 1) * (nL - 1), y = clamp(toI(a), 0, nA - 1), z = clamp(toI(b), 0, nA - 1);
      const x0 = Math.min(nL - 2, Math.floor(x)), y0 = Math.min(nA - 2, Math.floor(y)), z0 = Math.min(nA - 2, Math.floor(z));
      const fx = x - x0, fy = y - y0, fz = z - z0;
      let ra = 0, rb = 0;
      for (let c = 0; c < 8; c++) {
        const ix = x0 + (c & 1), iy = y0 + ((c >> 1) & 1), iz = z0 + ((c >> 2) & 1);
        const w = ((c & 1) ? fx : 1 - fx) * (((c >> 1) & 1) ? fy : 1 - fy) * (((c >> 2) & 1) ? fz : 1 - fz);
        const j = (ix * nA + iy) * nA + iz; ra += w * FA[j]; rb += w * FB[j];
      }
      out[0] = ra; out[1] = rb; return out;
    };
  }

  // ---------- match score ----------
  // Sliced Wasserstein distance in Oklab: project both colour clouds onto fixed directions, sort, compare.
  const SCORE_N = 4000;
  const SCORE_DIRS = (() => {
    const out = [], n = 48, g = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + 0.5) * 2 / n, r = Math.sqrt(1 - y * y), t = g * i;
      out.push([y, r * Math.cos(t), r * Math.sin(t)]); // L, a, b
    }
    return out;
  })();
  function subsample3(arrs, n) {
    const len = arrs[0].length, k = Math.min(n, len), out = new Float64Array(k * 3), step = len / k;
    for (let j = 0; j < k; j++) { const q = Math.floor(j * step); out[j * 3] = arrs[0][q]; out[j * 3 + 1] = arrs[1][q]; out[j * 3 + 2] = arrs[2][q]; }
    return out;
  }
  function scoreSamples(codes, R) {
    const n = codes.length / 3, k = Math.min(SCORE_N, n), step = n / k, c = new Float32Array(k * 3);
    for (let j = 0; j < k; j++) { const q = Math.floor(j * step) * 3; c[j * 3] = codes[q]; c[j * 3 + 1] = codes[q + 1]; c[j * 3 + 2] = codes[q + 2]; }
    return { codes: c, ref: subsample3([R.L, R.a, R.b], SCORE_N) };
  }
  function slicedDistance(P, Q) {
    const np = P.length / 3, nq = Q.length / 3, K = 128, pp = new Float64Array(np), qq = new Float64Array(nq);
    let total = 0;
    for (const d of SCORE_DIRS) {
      for (let i = 0; i < np; i++) pp[i] = P[i * 3] * d[0] + P[i * 3 + 1] * d[1] + P[i * 3 + 2] * d[2];
      for (let i = 0; i < nq; i++) qq[i] = Q[i * 3] * d[0] + Q[i * 3 + 1] * d[1] + Q[i * 3 + 2] * d[2];
      pp.sort(); qq.sort();
      let s = 0;
      for (let j = 0; j < K; j++) { const t = (j + 0.5) / K; s += Math.abs(pp[Math.floor(t * np)] - qq[Math.floor(t * nq)]); }
      total += s / K;
    }
    return 100 * total / SCORE_DIRS.length;
  }
  /**
   * How close the graded footage's colours are to the reference's, before and after the LUT.
   * Returns {before, after, closer} where closer is the share of the gap the LUT closed (0..1, can be < 0).
   * Note: with "different scene" matches, a perfect score isn't the goal; it's a comparison tool.
   */
  function matchScore(model, lut) {
    const sc = model.score; if (!sc) return null;
    const conv = makeConverter(model.profile, model.exposure, model.display), toL = transfer(model.display).toLin;
    const n = sc.codes.length / 3, before = new Float64Array(n * 3), after = new Float64Array(n * 3);
    const d = [0, 0, 0], o = [0, 0, 0], lab = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const r = sc.codes[i * 3], g = sc.codes[i * 3 + 1], b = sc.codes[i * 3 + 2];
      conv(r, g, b, d); linToOklab(toL(d[0]), toL(d[1]), toL(d[2]), lab);
      before[i * 3] = lab[0]; before[i * 3 + 1] = lab[1]; before[i * 3 + 2] = lab[2];
      sampleLut(lut, r, g, b, o); linToOklab(toL(o[0]), toL(o[1]), toL(o[2]), lab);
      after[i * 3] = lab[0]; after[i * 3 + 1] = lab[1]; after[i * 3 + 2] = lab[2];
    }
    const b0 = slicedDistance(before, sc.ref), a0 = slicedDistance(after, sc.ref);
    return { before: b0, after: a0, closer: b0 > 1e-3 ? 1 - a0 / b0 : 1 };
  }

  // ---------- grade construction ----------
  const DEFAULTS = { strength: 0.8, tone: 0.6, brightness: 0.5, colour: 1, saturation: 1, skin: 0.6, focus: 0.5, scene: 0.1, palette: 0.3, stretchMin: 0.5, stretchMax: 1.8, engine: 'new' };
  // New-engine constants, tuned on the test set (tests/bench):
  //   priorMid: across different scenes, how much of the reference's mid-tone offset (from typical footage) to copy
  //   tau0/tau1: how large a colour move the transport trusts before damping it, at Different / Same scene (Oklab)
  //   fieldK: how many samples a colour needs nearby before the transport moves it (else it falls back to no move)
  const NEW_ENGINE = { priorMid: 0.6, tau0: 0.05, tau1: 0.25, fieldK: 0.15 };

  /** Monotone cubic (Fritsch–Carlson) interpolator through (xs, ys), linear extrapolation outside. */
  function monotoneCurve(xs, ys) {
    const n = xs.length, d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const al = m[i] / d[i], be = m[i + 1] / d[i], h = al * al + be * be;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * al * d[i]; m[i + 1] = t * be * d[i]; }
    }
    const sLo = clamp(d[0], 0.3, 1.6), sHi = clamp(d[n - 2], 0.3, 1.6);
    return (x) => {
      if (x <= xs[0]) return ys[0] - (xs[0] - x) * sLo;
      if (x >= xs[n - 1]) return ys[n - 1] + (x - xs[n - 1]) * sHi;
      let i = 0; while (x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }

  /** Builds the per-pixel grade function from a fitted model + slider settings. */
  function buildGrade(model, settings) {
    const o = Object.assign({}, DEFAULTS, settings || {});
    const { toLin, toDisp } = transfer(model.display);
    // `scene` = how much to trust that footage and reference show similar content.
    // 1 = same scene (full statistical match); 0 = different scene (only copy what is content-independent).
    const al = clamp(o.scene, 0, 1);
    const cdfIn = (L) => al * model.cdfS(L) + (1 - al) * priorCdf(L);
    const isNew = o.engine !== 'classic' && !!model.perRef;
    const NE = Object.assign({}, NEW_ENGINE, o.tuning || {});
    // the new engine reads the references through consensus: per statistic, the weighted median of the stills
    const pr = isNew ? model.perRef : null, prW = pr ? pr.map((r) => r.weight) : null;
    const qR = isNew ? (p) => wmedian(pr.map((r) => r.q(p)), prW) : model.qR;

    // ---- tone: black point, white point and mid-tones through quantile anchors
    const P = [0.01, 0.25, 0.5, 0.75, 0.99];
    const midTrust = lerp(0.3, 1, al);
    const medShift = qR(0.5) - model.qS(0.5);
    const xs = [], ys = [];
    for (let k = 0; k < P.length; k++) {
      const x = model.qS(P[k]), r = qR(P[k]);
      let y = (k === 0 || k === P.length - 1) ? r : lerp(x + o.brightness * medShift, r, midTrust);
      if (isNew) {
        // different scene: copy how far the reference sits from typical footage, not from this frame
        const qp = PRIOR.muL + PRIOR.sdL * Math.SQRT2 * erfinv(2 * P[k] - 1);
        const dDiff = (k === 0 || k === P.length - 1) ? r - clamp(qp, 0, 1) : (r - clamp(qp, 0, 1)) * NE.priorMid * (0.5 + o.brightness);
        y = lerp(x + dDiff, r, al);
      }
      if (xs.length && x < xs[xs.length - 1] + 0.03) continue; // skip anchors that are too close (clipped footage)
      xs.push(x); ys.push(Math.max(y, ys.length ? ys[ys.length - 1] + 0.005 : -1));
    }
    if (xs.length < 2) { xs.length = 0; ys.length = 0; xs.push(0, 1); ys.push(0, 1); }
    const raw = monotoneCurve(xs, ys);
    const N = 256, lut1d = new Float64Array(N);
    for (let k = 0; k < N; k++) { const L = k / (N - 1); lut1d[k] = Math.max(0, L + o.tone * (raw(L) - L)); }
    for (let k = 1; k < N; k++) if (lut1d[k] < lut1d[k - 1]) lut1d[k] = lut1d[k - 1];
    // highlight shoulder: if the curve overshoots white, roll it off smoothly from SHOULDER up instead of clipping
    const top = lut1d[N - 1], SHOULDER = 0.82;
    if (top > 1) {
      const p = (top - SHOULDER) / (1 - SHOULDER);
      for (let k = 0; k < N; k++) if (lut1d[k] > SHOULDER) {
        const t = (lut1d[k] - SHOULDER) / (top - SHOULDER);
        lut1d[k] = SHOULDER + (1 - SHOULDER) * (1 - Math.pow(1 - t, p));
      }
    }
    const tone = (L) => { const x = clamp(L, 0, 1) * (N - 1), i = Math.min(N - 2, Math.floor(x)); return lerp(lut1d[i], lut1d[i + 1], x - i); };

    // ---- colour, model 1 ("look"): per-zone tint from near-neutral pixels + overall saturation
    const tintTrust = lerp(0.3, 1, al);
    const tIn = model.nS.tints.map((t) => ({ a: lerp(PRIOR.ta, t.a, tintTrust), b: lerp(PRIOR.tb, t.b, tintTrust) }));
    const tR = isNew ? [0, 1, 2].map((z) => ({ a: wmedian(pr.map((r) => r.n.tints[z].a), prW), b: wmedian(pr.map((r) => r.n.tints[z].b), prW) })) : model.nR.tints;
    const refMedC = isNew ? wmedian(pr.map((r) => r.n.medC), prW) : model.nR.medC;
    const sat = clamp(refMedC / Math.max(1e-4, lerp(PRIOR.medC, model.nS.medC, al)), 0.55, 1.5);
    let field = null;
    const fd = [0, 0];
    // ---- colour, model 2 ("palette"): full per-zone colour distribution transfer (MKL)
    const zIn = model.zS.map((z) => ({
      ma: lerp(PRIOR.ma, z.ma, al), mb: lerp(PRIOR.mb, z.mb, al),
      C: z.C.map((c, i) => lerp(PRIOR.C[i], c, al)),
    }));
    const Ts = [0, 1, 2].map((z) => mkl(zIn[z].C, model.zR[z].C, o.stretchMin, o.stretchMax));
    const w = [0, 0, 0], lab = [0, 0, 0], lin = [0, 0, 0];
    function mklAt(L0, a0, b0, out) { // the classic palette transfer (linear per zone)
      zoneWeights(cdfIn(L0), w);
      let pa = 0, pb = 0;
      for (let z = 0; z < 3; z++) {
        const S = zIn[z], R = model.zR[z], T = Ts[z], da = a0 - S.ma, db = b0 - S.mb;
        pa += w[z] * (T[0] * da + T[1] * db + R.ma); pb += w[z] * (T[2] * da + T[3] * db + R.mb);
      }
      out[0] = pa; out[1] = pb; return out;
    }
    // ---- new engine "palette": the linear transfer first, then sliced optimal transport for what it can't do
    // (bending some hues and not others), smoothed into a colour field. Cached per Match type.
    if (isNew && o.palette > 0) {
      model._fields = model._fields || {};
      const key = al.toFixed(2) + '|' + NE.tau0 + '|' + NE.tau1 + '|' + NE.fieldK;
      if (!model._fields[key]) {
        const S = model.otS, src = new Float64Array(S.length), t = [0, 0];
        for (let i = 0; i < S.length; i += 3) { mklAt(S[i], S[i + 1], S[i + 2], t); src[i] = S[i]; src[i + 1] = t[0]; src[i + 2] = t[1]; }
        model._fields[key] = transportField(src, slicedTransport(src, model.otR), lerp(NE.tau0, NE.tau1, al), NE.fieldK);
      }
      field = model._fields[key];
    }

    // Soft gamut compression: colours inside KNEE of the way to the gamut edge are untouched; beyond that,
    // chroma is eased in smoothly so saturated colours approach the edge without a visible kink.
    const KNEE = 0.8, inGamut = (v) => v[0] >= -1e-4 && v[1] >= -1e-4 && v[2] >= -1e-4 && v[0] <= 1.0001 && v[1] <= 1.0001 && v[2] <= 1.0001;
    function gamutMap(L, a, b, out) {
      L = clamp(L, 0, 1);
      oklabToLin(L, a / KNEE, b / KNEE, out);
      if (inGamut(out)) return oklabToLin(L, a, b, out); // well inside: untouched
      // find the edge: largest t with (L, a·t, b·t) in gamut
      let lo = 0, hi = 1 / KNEE;
      for (let it = 0; it < 16; it++) {
        const t = (lo + hi) / 2; oklabToLin(L, a * t, b * t, out);
        if (inGamut(out)) lo = t; else hi = t;
      }
      const x = 1 / Math.max(lo, 1e-6); // how far towards the edge, 1 = on it
      const y = KNEE + (1 - KNEE) * Math.tanh((x - KNEE) / (1 - KNEE));
      const s = Math.min(1, y / x);
      oklabToLin(L, a * s, b * s, out);
      out[0] = clamp(out[0], 0, 1); out[1] = clamp(out[1], 0, 1); out[2] = clamp(out[2], 0, 1);
      return out;
    }

    // skin detection (1.5): the footage's own skin colours, and (when the reference shows people too) a gentle
    // move towards the reference's skin tone, capped so a very different skin tone isn't forced onto anyone
    const skS = model.skinS && (model.skinS.none || model.skinS.C) ? model.skinS : null;
    let skInv = null; const skShift = [0, 0];
    if (skS && !skS.none) {
      const c = skS.C, det = c[0] * c[3] - c[1] * c[2];
      skInv = [c[3] / det, -c[1] / det, -c[2] / det, c[0] / det];
      const R = model.skinR;
      if (R && !R.none) {
        let dA = R.a - skS.a, dB = R.b - skS.b; const m = Math.hypot(dA, dB), cap = 0.025;
        if (m > cap) { dA *= cap / m; dB *= cap / m; }
        skShift[0] = 0.5 * dA; skShift[1] = 0.5 * dB;
      }
    }

    /** display rgb in -> display rgb out */
    return function grade(r, g, b, out) {
      linToOklab(toLin(r), toLin(g), toLin(b), lab);
      const L0 = lab[0], a0 = lab[1], b0 = lab[2];
      zoneWeights(cdfIn(L0), w);
      let la = 0, lb = 0, pa = 0, pb = 0;
      for (let z = 0; z < 3; z++) {
        la += w[z] * (tR[z].a + (a0 - tIn[z].a) * sat);
        lb += w[z] * (tR[z].b + (b0 - tIn[z].b) * sat);
        const S = zIn[z], R = model.zR[z], T = Ts[z];
        const da = a0 - S.ma, db = b0 - S.mb;
        pa += w[z] * (T[0] * da + T[1] * db + R.ma);
        pb += w[z] * (T[2] * da + T[3] * db + R.mb);
      }
      if (field) { field(L0, pa, pb, fd); pa += fd[0]; pb += fd[1]; }
      let na = lerp(la, pa, o.palette), nb = lerp(lb, pb, o.palette);
      na = lerp(a0, na, o.colour); nb = lerp(b0, nb, o.colour);
      // skin protection: keep skin hues close to the source, allow a gentle tint
      if (o.skin > 0 && !(skS && skS.none)) {
        let sw;
        if (skS) { // skin detection ran: protect the colours that were actually skin in this footage
          const da = a0 - skS.a, db = b0 - skS.b, dl = (L0 - skS.L) / (2.5 * skS.sdL);
          const m2 = (skInv[0] * da * da + 2 * skInv[1] * da * db + skInv[3] * db * db) / 4; // within ~2 sd
          sw = Math.exp(-0.5 * m2) * Math.exp(-0.5 * dl * dl);
        } else { // no detection: a hue range typical of skin
          const C = Math.hypot(a0, b0), h = Math.atan2(b0, a0) * 180 / Math.PI;
          const dh = (h - 58) / 22;
          sw = Math.exp(-dh * dh) * smoothstep(0.012, 0.035, C) * (1 - smoothstep(0.13, 0.2, C)) * smoothstep(0.25, 0.4, L0);
        }
        const p = o.skin * sw;
        na = lerp(na, a0 + 0.3 * (na - a0) + skShift[0], p); nb = lerp(nb, b0 + 0.3 * (nb - b0) + skShift[1], p);
      }
      na *= o.saturation; nb *= o.saturation;
      gamutMap(tone(L0), na, nb, lin);
      const R1 = toDisp(lin[0]), G1 = toDisp(lin[1]), B1 = toDisp(lin[2]);
      out[0] = lerp(r, R1, o.strength); out[1] = lerp(g, G1, o.strength); out[2] = lerp(b, B1, o.strength);
      return out;
    };
  }

  // ---------- LUT ----------
  /** Bakes camera conversion + grade into a 3D LUT (Float32Array, r fastest). */
  /**
   * @param opts.inputProfile  bake for a different input than the footage, e.g. 'rec709' to get a display-referred
   *                           LUT (for photo editors) from a model fitted on log or RAW footage.
   */
  function bakeLut(model, settings, size, opts) {
    size = size || 33;
    const repair = !(opts && opts.repair === false);
    const inProfile = (opts && opts.inputProfile) || model.profile;
    const convert = makeConverter(inProfile, inProfile === model.profile ? model.exposure : 0, model.display);
    const grade = buildGrade(model, settings);
    const lut = new Float32Array(size * size * size * 3);
    const d = [0, 0, 0], o = [0, 0, 0];
    let i = 0;
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
      convert(r / (size - 1), g / (size - 1), b / (size - 1), d);
      grade(d[0], d[1], d[2], o);
      lut[i++] = o[0]; lut[i++] = o[1]; lut[i++] = o[2];
    }
    const out = { size, data: lut };
    out.repaired = repair ? repairMonotone(out) : 0;
    return out;
  }

  // ---------- LUT quality ----------
  /** Pool-adjacent-violators: closest non-decreasing sequence (least squares), in place. Returns #changed. */
  function isotonic(v) {
    const n = v.length, val = new Float64Array(n), wt = new Float64Array(n), len = new Int32Array(n);
    let m = 0;
    for (let i = 0; i < n; i++) {
      val[m] = v[i]; wt[m] = 1; len[m] = 1; m++;
      while (m > 1 && val[m - 2] > val[m - 1]) {
        const w = wt[m - 2] + wt[m - 1];
        val[m - 2] = (val[m - 2] * wt[m - 2] + val[m - 1] * wt[m - 1]) / w; wt[m - 2] = w; len[m - 2] += len[m - 1]; m--;
      }
    }
    let k = 0, changed = 0;
    for (let j = 0; j < m; j++) for (let t = 0; t < len[j]; t++, k++) { if (Math.abs(v[k] - val[j]) > 1e-7) changed++; v[k] = val[j]; }
    return changed;
  }
  /**
   * Tone-reversal repair: along each input axis, the matching output channel must never go down
   * (a brighter red input never gives a darker red output). Reversals are the main cause of banding.
   * Fixed with the smallest possible change. Returns the number of grid values adjusted.
   */
  function repairMonotone(lut) {
    const S = lut.size, d = lut.data, line = new Float64Array(S), stride = [3, S * 3, S * S * 3];
    let changed = 0;
    for (let c = 0; c < 3; c++) {
      for (let u = 0; u < S; u++) for (let v = 0; v < S; v++) {
        const base = c === 0 ? (v * S * S + u * S) * 3 : c === 1 ? (v * S * S + u) * 3 : (v * S + u) * 3;
        let bad = false;
        for (let i = 0; i < S; i++) { line[i] = d[base + i * stride[c] + c]; if (i && line[i] < line[i - 1] - 1e-6) bad = true; }
        if (!bad) continue;
        changed += isotonic(line);
        for (let i = 0; i < S; i++) d[base + i * stride[c] + c] = line[i];
      }
    }
    return changed;
  }
  function lutToOklab(lut, toL) {
    const d = lut.data, n = d.length / 3, out = new Float32Array(n * 3), lab = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      linToOklab(toL(d[i * 3]), toL(d[i * 3 + 1]), toL(d[i * 3 + 2]), lab);
      out[i * 3] = lab[0]; out[i * 3 + 1] = lab[1]; out[i * 3 + 2] = lab[2];
    }
    return out;
  }
  /**
   * Checks a finished LUT against the plain camera conversion (same footage, no grade) and reports:
   * - banding risk: places where the grade stretches neighbouring colours far apart (8-bit steps become visible)
   * - hue flips: neighbouring colours whose hue jumps although it didn't before the grade
   * - clipping: colours pushed to pure black/white or a primary that weren't near it before
   * Returns {stretch, hueFlips, clipped, repaired, warnings: [{level, text}]}.
   */
  function lutQuality(lut, model) {
    const S = lut.size, toL = transfer(model.display).toLin;
    const conv = bakeConversionLut(model.profile, model.exposure, S, model.display);
    const G = lutToOklab(lut, toL), C = lutToOklab(conv, toL);
    // only judge the colours this footage actually contains (the corners of every grid cell it touches)
    const used = new Uint8Array(S * S * S);
    if (model.score) {
      const c = model.score.codes, n1 = S - 1;
      for (let k = 0; k < c.length; k += 3) {
        const x = Math.min(n1 - 1, Math.floor(clamp(c[k], 0, 1) * n1)), y = Math.min(n1 - 1, Math.floor(clamp(c[k + 1], 0, 1) * n1)), z = Math.min(n1 - 1, Math.floor(clamp(c[k + 2], 0, 1) * n1));
        for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) used[((z + dz) * S + y + dy) * S + x + dx] = 1;
      }
    } else used.fill(1);
    const ratios = [], step = [1, S, S * S];
    let flips = 0, pairs = 0;
    const hue = (A, i) => Math.atan2(A[i * 3 + 2], A[i * 3 + 1]);
    const chroma = (A, i) => Math.hypot(A[i * 3 + 1], A[i * 3 + 2]);
    const dist = (A, i, j) => Math.hypot(A[i * 3] - A[j * 3], A[i * 3 + 1] - A[j * 3 + 1], A[i * 3 + 2] - A[j * 3 + 2]);
    const dh = (x, y) => { let e = Math.abs(x - y); if (e > Math.PI) e = 2 * Math.PI - e; return e; };
    for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (z * S + y) * S + x, pos = [x, y, z];
      if (!used[i]) continue;
      for (let ax = 0; ax < 3; ax++) {
        if (pos[ax] === S - 1 || !used[i + step[ax]]) continue;
        const j = i + step[ax], dc = dist(C, i, j);
        pairs++;
        if (dc > 4e-3) ratios.push(dist(G, i, j) / dc);
        if (chroma(G, i) > 0.06 && chroma(G, j) > 0.06 && chroma(C, i) > 0.03 && chroma(C, j) > 0.03 &&
            dh(hue(G, i), hue(G, j)) > 1.05 && dh(hue(C, i), hue(C, j)) < 0.35) flips++;
      }
    }
    ratios.sort((a, b) => a - b);
    const stretch = ratios.length ? ratios[Math.floor(ratios.length * 0.999)] : 1;
    let clipped = 0, usedN = 0;
    const d = lut.data, e = conv.data, n = d.length / 3;
    for (let i = 0; i < n; i++) {
      if (!used[i]) continue;
      usedN++;
      let now = false, before = false;
      for (let c = 0; c < 3; c++) {
        if (d[i * 3 + c] <= 0.001 || d[i * 3 + c] >= 0.999) now = true;
        if (e[i * 3 + c] <= 0.02 || e[i * 3 + c] >= 0.98) before = true;
      }
      if (now && !before) clipped++;
    }
    const clipShare = clipped / Math.max(1, usedN), warnings = [];
    if (stretch > 3) warnings.push({ level: 'warn', text: 'Banding risk: the look stretches some of your colours ' + stretch.toFixed(1) + '\u00d7 apart, so smooth gradients may show steps. Lower Strength or Copy palette.' });
    else if (stretch > 2.2) warnings.push({ level: 'info', text: 'Strong look: some colours are stretched ' + stretch.toFixed(1) + '\u00d7. Check gradients such as skies.' });
    if (flips > pairs * 0.002) warnings.push({ level: 'warn', text: 'Hue jumps: some neighbouring colours change hue sharply. Lower Copy palette.' });
    if (clipShare > 0.08) warnings.push({ level: 'info', text: Math.round(clipShare * 100) + '% of colours are pushed to the edge (clipped). Lower Contrast & tone or Saturation if detail goes missing.' });
    if (lut.repaired) warnings.push({ level: 'ok', text: 'Fixed ' + lut.repaired + ' small tone reversals automatically.' });
    return { stretch, hueFlips: flips, clipped: clipShare, repaired: lut.repaired || 0, warnings };
  }

  /** Conversion only (no grade), e.g. for the "before" view of log footage. */
  function bakeConversionLut(profile, exposure, size, display) {
    size = size || 33;
    const convert = makeConverter(profile, exposure, display);
    const lut = new Float32Array(size * size * size * 3), d = [0, 0, 0];
    let i = 0;
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
      convert(r / (size - 1), g / (size - 1), b / (size - 1), d);
      lut[i++] = d[0]; lut[i++] = d[1]; lut[i++] = d[2];
    }
    return { size, data: lut };
  }

  function toCube(lut, title) {
    const lines = [
      '# Created by LUTrep (colour match LUT)',
      'TITLE "' + String(title || 'LUTrep').replace(/"/g, '') + '"',
      'LUT_3D_SIZE ' + lut.size,
      'DOMAIN_MIN 0.0 0.0 0.0',
      'DOMAIN_MAX 1.0 1.0 1.0',
      '',
    ];
    const d = lut.data;
    for (let i = 0; i < d.length; i += 3) lines.push(d[i].toFixed(6) + ' ' + d[i + 1].toFixed(6) + ' ' + d[i + 2].toFixed(6));
    return lines.join('\n') + '\n';
  }

  function identityLut(size) {
    size = size || 2;
    const lut = new Float32Array(size * size * size * 3); let i = 0;
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
      lut[i++] = r / (size - 1); lut[i++] = g / (size - 1); lut[i++] = b / (size - 1);
    }
    return { size, data: lut };
  }

  /** Trilinear LUT lookup on 0..1 input. */
  function sampleLut(lut, r, g, b, o) {
    const n = lut.size - 1, d = lut.data;
    const x = clamp(r, 0, 1) * n, y = clamp(g, 0, 1) * n, z = clamp(b, 0, 1) * n;
    const x0 = Math.min(n - 1, Math.floor(x)), y0 = Math.min(n - 1, Math.floor(y)), z0 = Math.min(n - 1, Math.floor(z));
    const fx = x - x0, fy = y - y0, fz = z - z0, S = lut.size;
    for (let c = 0; c < 3; c++) {
      const at = (i, j, k) => d[((k * S + j) * S + i) * 3 + c];
      const c00 = lerp(at(x0, y0, z0), at(x0 + 1, y0, z0), fx), c10 = lerp(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), fx);
      const c01 = lerp(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), fx), c11 = lerp(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), fx);
      o[c] = lerp(lerp(c00, c10, fy), lerp(c01, c11, fy), fz);
    }
    return o;
  }

  /**
   * Fast in-place trilinear LUT application on 8-bit RGBA pixels (alpha untouched).
   * Used for previews and for full-resolution photo export.
   */
  function applyLutToRGBA(lut, px) {
    const S = lut.size, n = S - 1, d = lut.data, S2 = S * S, f = n / 255;
    for (let i = 0; i < px.length; i += 4) {
      const x = px[i] * f, y = px[i + 1] * f, z = px[i + 2] * f;
      const x0 = x >= n ? n - 1 : x | 0, y0 = y >= n ? n - 1 : y | 0, z0 = z >= n ? n - 1 : z | 0;
      const fx = x - x0, fy = y - y0, fz = z - z0;
      const i000 = (z0 * S2 + y0 * S + x0) * 3, i100 = i000 + 3, i010 = i000 + S * 3, i110 = i010 + 3;
      const i001 = i000 + S2 * 3, i101 = i001 + 3, i011 = i001 + S * 3, i111 = i011 + 3;
      for (let c = 0; c < 3; c++) {
        const c00 = d[i000 + c] + (d[i100 + c] - d[i000 + c]) * fx, c10 = d[i010 + c] + (d[i110 + c] - d[i010 + c]) * fx;
        const c01 = d[i001 + c] + (d[i101 + c] - d[i001 + c]) * fx, c11 = d[i011 + c] + (d[i111 + c] - d[i011 + c]) * fx;
        const c0 = c00 + (c10 - c00) * fy, c1 = c01 + (c11 - c01) * fy;
        px[i + c] = (c0 + (c1 - c0) * fz) * 255 + 0.5;
      }
    }
    return px;
  }

  /** Applies a LUT to an image, returns a new Uint8ClampedArray RGBA. */
  function applyLutToImage(lut, img) {
    const isFloat = img.data instanceof Float32Array || img.data instanceof Float64Array;
    if (!isFloat && (img.channels || 4) === 4) {
      const out = new Uint8ClampedArray(img.data);
      return applyLutToRGBA(lut, out);
    }
    const out = new Uint8ClampedArray(img.width * img.height * 4);
    if (isFloat && (img.channels || 4) === 3) { // fast path: float RGB (RAW previews)
      const d = img.data, o3 = [0, 0, 0];
      for (let p = 0, n = img.width * img.height; p < n; p++) {
        lutLookup(lut, d[p * 3], d[p * 3 + 1], d[p * 3 + 2], o3, 0);
        out[p * 4] = o3[0] * 255 + 0.5; out[p * 4 + 1] = o3[1] * 255 + 0.5; out[p * 4 + 2] = o3[2] * 255 + 0.5; out[p * 4 + 3] = 255;
      }
      return out;
    }
    const get = pixelGetter(img), px = [0, 0, 0], o = [0, 0, 0];
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      get(x, y, px); sampleLut(lut, px[0], px[1], px[2], o);
      const i = (y * img.width + x) * 4;
      out[i] = o[0] * 255 + 0.5; out[i + 1] = o[1] * 255 + 0.5; out[i + 2] = o[2] * 255 + 0.5; out[i + 3] = 255;
    }
    return out;
  }

  // ---------- camera RAW (decoded by LibRaw to linear, Rec.709/sRGB primaries, 16-bit) ----------
  // RAW pixels are stored in LUTrep's hidden 'raw' profile: DaVinci Intermediate of (linear × RAW_SCALE),
  // which spreads 10+ stops evenly across the LUT instead of crowding the shadows.
  const RAW_SCALE = 16; // must match tools/gen_profiles.py
  function encodeDI(x) {
    return x <= 0.00262409 ? x * 10.44426855 : (Math.log2(x + 0.0075) + 7) * 0.07329248;
  }
  /** 65536-entry table: 16-bit linear RAW value → encoded 0..1 input for the 'raw' profile. */
  function rawEncodeTable() {
    const t = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) t[i] = Math.min(1, encodeDI((i / 65535) * RAW_SCALE));
    return t;
  }

  /**
   * Downscales a linear 16-bit RGB RAW image (averaging in linear light) and encodes it for the 'raw' profile.
   * @param raw {width, height, data: Uint16Array RGB}
   * @returns Float32 RGB image {width, height, data, channels: 3}
   */
  function rawToImage(raw, maxSide, table) {
    table = table || rawEncodeTable();
    const s = Math.min(1, maxSide / Math.max(raw.width, raw.height));
    const W = Math.max(1, Math.round(raw.width * s)), H = Math.max(1, Math.round(raw.height * s));
    const out = new Float32Array(W * H * 3), d = raw.data, RW = raw.width;
    for (let y = 0; y < H; y++) {
      const y0 = Math.floor(y / s), y1 = Math.min(raw.height, Math.max(y0 + 1, Math.floor((y + 1) / s)));
      for (let x = 0; x < W; x++) {
        const x0 = Math.floor(x / s), x1 = Math.min(RW, Math.max(x0 + 1, Math.floor((x + 1) / s)));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
          const i = (yy * RW + xx) * 3; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
        }
        const o = (y * W + x) * 3;
        out[o] = table[Math.round(r / n)]; out[o + 1] = table[Math.round(g / n)]; out[o + 2] = table[Math.round(b / n)];
      }
    }
    return { width: W, height: H, data: out, channels: 3 };
  }

  /** Suggested exposure (stops) so the RAW's median brightness lands at a typical photo mid-tone. */
  function rawAutoExposure(raw) {
    const d = raw.data, n = d.length / 3, step = Math.max(1, Math.floor(n / 200000)), ys = [];
    for (let p = 0; p < n; p += step) { const i = p * 3; ys.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 65535); }
    ys.sort((a, b) => a - b);
    const med = Math.max(ys[Math.floor(ys.length / 2)], 1e-5);
    return clamp(Math.round(Math.log2(0.16 / med) * 10) / 10, -2, 5);
  }

  /** Fast trilinear lookup for float RGB (0..1) input. out = 3 floats. */
  function lutLookup(lut, r, g, b, out, o) {
    const S = lut.size, n = S - 1, d = lut.data, S2 = S * S;
    const x = (r <= 0 ? 0 : r >= 1 ? 1 : r) * n, y = (g <= 0 ? 0 : g >= 1 ? 1 : g) * n, z = (b <= 0 ? 0 : b >= 1 ? 1 : b) * n;
    const x0 = x >= n ? n - 1 : x | 0, y0 = y >= n ? n - 1 : y | 0, z0 = z >= n ? n - 1 : z | 0;
    const fx = x - x0, fy = y - y0, fz = z - z0;
    const i000 = (z0 * S2 + y0 * S + x0) * 3, i100 = i000 + 3, i010 = i000 + S * 3, i110 = i010 + 3;
    const i001 = i000 + S2 * 3, i101 = i001 + 3, i011 = i001 + S * 3, i111 = i011 + 3;
    for (let c = 0; c < 3; c++) {
      const c00 = d[i000 + c] + (d[i100 + c] - d[i000 + c]) * fx, c10 = d[i010 + c] + (d[i110 + c] - d[i010 + c]) * fx;
      const c01 = d[i001 + c] + (d[i101 + c] - d[i001 + c]) * fx, c11 = d[i011 + c] + (d[i111 + c] - d[i011 + c]) * fx;
      const c0 = c00 + (c10 - c00) * fy, c1 = c01 + (c11 - c01) * fy;
      out[o + c] = c0 + (c1 - c0) * fz;
    }
  }

  /**
   * Grades rows [y0, y1) of a full-resolution linear 16-bit RAW image through a LUT baked for the 'raw' profile.
   * Writes 8-bit RGBA (out8, length (y1-y0)*width*4) and/or 16-bit RGB (out16, full image size).
   */
  function gradeRawRows(lut, raw, table, y0, y1, out8, out16) {
    const W = raw.width, d = raw.data, o = [0, 0, 0];
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      lutLookup(lut, table[d[i]], table[d[i + 1]], table[d[i + 2]], o, 0);
      if (out8) { const q = ((y - y0) * W + x) * 4; out8[q] = o[0] * 255 + 0.5; out8[q + 1] = o[1] * 255 + 0.5; out8[q + 2] = o[2] * 255 + 0.5; out8[q + 3] = 255; }
      if (out16) { out16[i] = o[0] * 65535 + 0.5; out16[i + 1] = o[1] * 65535 + 0.5; out16[i + 2] = o[2] * 65535 + 0.5; }
    }
  }

  // ---------- Adobe Lightroom / Camera Raw creative profile (.xmp) ----------
  // An Adobe "RGBTable" look: a 3D table of 16-bit offsets from identity (red outermost, blue innermost),
  // tagged sRGB primaries + sRGB curve, zlib-compressed, prefixed with its length and written in Adobe's
  // base-85 alphabet. The table's id is the MD5 of the uncompressed table. Format as implemented by the
  // DNG SDK's dng_rgb_table and matched by independent open-source encoders/decoders.
  const ADOBE85 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?`\'|()[]{}@%$#';

  function adobe85(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 4) {
      const n = Math.min(4, bytes.length - i);
      let v = 0;
      for (let k = n - 1; k >= 0; k--) v = v * 256 + bytes[i + k];
      for (let k = 0; k <= n && k < 5; k++) { s += ADOBE85[v % 85]; v = Math.floor(v / 85); }
    }
    return s;
  }

  /** MD5 (RFC 1321) → uppercase hex. */
  function md5Hex(bytes) {
    const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    const len = bytes.length, padded = new Uint8Array(((len + 8) >> 6 << 6) + 64);
    padded.set(bytes); padded[len] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, (len * 8) >>> 0, true); dv.setUint32(padded.length - 4, Math.floor(len / 536870912), true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const M = new Uint32Array(16);
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        const sft = S[(i >> 4) * 4 + (i % 4)];
        const t = (A + F + K[i] + M[g]) >>> 0;
        A = D; D = C; C = B; B = (B + ((t << sft) | (t >>> (32 - sft)))) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    let hex = '';
    for (const w of [a0, b0, c0, d0]) for (let k = 0; k < 4; k++) hex += ((w >>> (8 * k)) & 255).toString(16).padStart(2, '0');
    return hex.toUpperCase();
  }

  /** Binary RGBTable block for a display-referred sRGB LUT (size 2..32). */
  function adobeTableBlock(lut) {
    const S = lut.size;
    if (S < 2 || S > 32) throw new Error('Lightroom profiles hold tables of 2 to 32 points');
    const n = S * S * S, buf = new ArrayBuffer(16 + n * 6 + 28), dv = new DataView(buf);
    dv.setUint32(0, 1, true); dv.setUint32(4, 1, true); dv.setUint32(8, 3, true); dv.setUint32(12, S, true);
    const nop = (i) => Math.floor((i * 65535 + (S >> 1)) / (S - 1));
    let o = 16;
    for (let r = 0; r < S; r++) for (let g = 0; g < S; g++) for (let b = 0; b < S; b++) {
      const i = ((b * S + g) * S + r) * 3; // LUTrep tables are red-fastest; Adobe's are blue-fastest
      const ref = [nop(r), nop(g), nop(b)];
      for (let c = 0; c < 3; c++) {
        const v = Math.round(clamp(lut.data[i + c], 0, 1) * 65535);
        dv.setUint16(o, (v - ref[c]) & 0xffff, true); o += 2;
      }
    }
    dv.setUint32(o, 0, true);        // primaries: sRGB
    dv.setUint32(o + 4, 1, true);    // encoding: sRGB curve
    dv.setUint32(o + 8, 0, true);    // gamut: clip
    dv.setFloat64(o + 12, 0, true);  // minimum Amount
    dv.setFloat64(o + 20, 2, true);  // maximum Amount (200%)
    return new Uint8Array(buf);
  }

  async function zlibDeflate(bytes) {
    if (typeof CompressionStream !== 'undefined') {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    return new Uint8Array(require('zlib').deflateSync(bytes, { level: 9 })); // Node
  }

  const xmlEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function randomHex32() {
    const b = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /**
   * Builds a Lightroom / Camera Raw creative profile (.xmp text) from a display-referred sRGB LUT (≤ 32 points).
   * Shows up in the Profile Browser under `group`, with an Amount slider (0–200%).
   */
  async function toAdobeProfile(lut, opts) {
    opts = opts || {};
    const block = adobeTableBlock(lut);
    const id = md5Hex(block);
    const z = await zlibDeflate(block);
    const payload = new Uint8Array(4 + z.length);
    new DataView(payload.buffer).setUint32(0, block.length, true);
    payload.set(z, 4);
    const enc = adobe85(payload);
    const name = xmlEsc(opts.name || 'LUTrep look'), group = xmlEsc(opts.group || 'LUTrep');
    const uuid = opts.uuid || randomHex32();
    return `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="LUTrep ${xmlEsc(api.VERSION)}">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   crs:PresetType="Look"
   crs:Cluster=""
   crs:UUID="${uuid}"
   crs:SupportsAmount="True"
   crs:SupportsColor="True"
   crs:SupportsMonochrome="True"
   crs:SupportsHighDynamicRange="True"
   crs:SupportsNormalDynamicRange="True"
   crs:SupportsSceneReferred="True"
   crs:SupportsOutputReferred="True"
   crs:RequiresRGBTables="False"
   crs:CameraModelRestriction=""
   crs:Copyright=""
   crs:ContactInfo=""
   crs:Version="14.3"
   crs:ProcessVersion="11.0"
   crs:ConvertToGrayscale="False"
   crs:RGBTable="${id}"
   crs:Table_${id}="${enc}"
   crs:HasSettings="True">
   <crs:Name>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${name}</rdf:li>
    </rdf:Alt>
   </crs:Name>
   <crs:Group>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${group}</rdf:li>
    </rdf:Alt>
   </crs:Group>
   <crs:Description>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">Made with LUTrep</rdf:li>
    </rdf:Alt>
   </crs:Description>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`;
  }

  /** Slider definitions shared by every LUTrep panel. */
  const SLIDERS = {
    main: [
      { key: 'strength', label: 'Strength', min: 0, max: 1, step: 0.01, unit: 'pct' },
      { key: 'scene', label: 'Match type', min: 0, max: 1, step: 0.01, unit: 'pct', ends: ['Different scene', 'Same scene'],
        tip: 'Slide right only if the reference shows the same location and light as your clip.' },
      { key: 'tone', label: 'Contrast & tone', min: 0, max: 1, step: 0.01, unit: 'pct' },
      { key: 'brightness', label: 'Copy brightness', min: 0, max: 1, step: 0.01, unit: 'pct',
        tip: 'Lower this when the reference is only dark (or bright) because of what is in it.' },
      { key: 'colour', label: 'Colour', min: 0, max: 1, step: 0.01, unit: 'pct' },
      { key: 'palette', label: 'Copy palette', min: 0, max: 1, step: 0.01, unit: 'pct',
        tip: "Higher = force the reference's colours onto your shot, not just its tint." },
    ],
    advanced: [
      { key: 'saturation', label: 'Saturation', min: 0, max: 2, step: 0.01, unit: 'mult' },
      { key: 'skin', label: 'Skin protection', min: 0, max: 1, step: 0.01, unit: 'pct' },
      { key: 'focus', label: 'Focus on people', min: 0, max: 1, step: 0.01, unit: 'pct', refit: true, needs: 'people',
        tip: 'How much more the people count than the rest of the picture when matching. Needs people in both your footage and the reference.' },
      { key: 'exposure', label: 'Exposure (log footage)', min: -3, max: 5, step: 0.1, unit: 'stops', refit: true },
    ],
  };
  /** How the sliders are grouped in every panel (keys refer to SLIDERS). */
  const SLIDER_GROUPS = [
    { key: 'match', label: 'Match', keys: ['strength', 'scene'] },
    { key: 'tone', label: 'Tone', keys: ['tone', 'brightness', 'exposure'] },
    { key: 'colour', label: 'Colour', keys: ['colour', 'palette', 'saturation', 'skin', 'focus'] },
  ];
  const sliderDef = (key) => SLIDERS.main.concat(SLIDERS.advanced).find((d) => d.key === key);
  function formatSlider(def, v) {
    if (def.unit === 'pct') return Math.round(v * 100) + '%';
    if (def.unit === 'mult') return v.toFixed(2) + '×';
    if (def.unit === 'stops') return (v > 0 ? '+' : '') + v.toFixed(1) + ' st';
    return String(v);
  }


  // ---------- per-shot balance (1.6) ----------
  // Evens out exposure and white balance between shots before the shared LUT, so one LUT fits them all.
  // Each shot gets a CDL (slope for Rec.709 footage, offset for log footage, which is how a gain looks in log).
  function inv3(m) {
    const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
  }
  function encoder(key) { // camera-linear → code value for a log profile (inverse of its decode table)
    const t = PROFILES[key].t, n = t.length - 1;
    return (v) => {
      if (v <= t[0]) return 0; if (v >= t[n]) return 1;
      let lo = 0, hi = n;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= v) lo = mid; else hi = mid; }
      return (lo + (v - t[lo]) / ((t[hi] - t[lo]) || 1)) / n;
    };
  }
  /** fn(r,g,b,out): camera code values → scene-linear Rec.709 (no display curve), for measuring exposure and white balance. */
  function sceneLinear(key, exposureStops) {
    const ev = Math.pow(2, exposureStops || 0);
    if (!key || key === 'rec709') return (r, g, b, o) => { o[0] = toLin(r) * ev; o[1] = toLin(g) * ev; o[2] = toLin(b) * ev; return o; };
    const p = PROFILES[key], t = p.t, n = t.length - 1, m = p.m;
    const dec = (v) => { const x = clamp(v, 0, 1) * n, i = Math.min(n - 1, Math.floor(x)); return Math.max(0, t[i] + (t[i + 1] - t[i]) * (x - i)); };
    return (r, g, b, o) => {
      const R = dec(r) * ev, G = dec(g) * ev, B = dec(b) * ev;
      o[0] = Math.max(0, m[0] * R + m[1] * G + m[2] * B); o[1] = Math.max(0, m[3] * R + m[4] * G + m[5] * B); o[2] = Math.max(0, m[6] * R + m[7] * G + m[8] * B);
      return o;
    };
  }
  /** Median brightness (Oklab L) and the colour cast of the near-neutral midtones of one or more frames. */
  function shotStats(imgs, profile, exposure) {
    const conv = sceneLinear(profile, exposure), same = (v) => v;
    const L = [], na = [], nb = [], aa = [], ab = [];
    for (const img of [].concat(imgs)) {
      const S = sampleOklab(img, conv, 12000, same);
      for (let i = 0; i < S.L.length; i++) {
        const l = S.L[i]; L.push(l);
        if (l < 0.2 || l > 0.92) continue;
        aa.push(S.a[i]); ab.push(S.b[i]);
      }
    }
    const med = (v) => { if (!v.length) return 0; const s = Float64Array.from(v).sort(); return s[s.length >> 1]; };
    // The cast is found where most midtone colours sit (a window that follows them), not where colours are
    // close to grey: a warm shot moves its greys out of any fixed "grey" window, but the crowd moves with it.
    let ca = med(aa), cb = med(ab), neutral = false;
    for (let it = 0; it < 3; it++) {
      na.length = 0; nb.length = 0;
      for (let i = 0; i < aa.length; i++) if (Math.hypot(aa[i] - ca, ab[i] - cb) < 0.04) { na.push(aa[i]); nb.push(ab[i]); }
      neutral = na.length >= Math.max(30, aa.length * 0.04);
      if (!neutral) break;
      ca = med(na); cb = med(nb);
    }
    return { L: med(L), a: ca, b: cb, neutral, n: L.length };
  }
  /** CDL that applies display-linear gains `g` to footage in `profile`. */
  function gainsToCdl(g, profile) {
    if (!profile || profile === 'rec709') return { slope: g.map((x) => Math.pow(x, 1 / 2.4)), offset: [0, 0, 0], power: [1, 1, 1] };
    const p = PROFILES[profile], Mi = inv3(p.m), enc = encoder(profile), grey = 0.18;
    const gc = [0, 1, 2].map((r) => Mi[r * 3] * g[0] + Mi[r * 3 + 1] * g[1] + Mi[r * 3 + 2] * g[2]); // camera-space gains for neutrals
    return { slope: [1, 1, 1], offset: gc.map((x) => enc(grey * Math.max(0.05, x)) - enc(grey)), power: [1, 1, 1] };
  }
  /** Applies a CDL to code values: out = clamp(in × slope + offset) ^ power. */
  function applyCdl(cdl, r, g, b, o) {
    const v = [r, g, b];
    for (let c = 0; c < 3; c++) o[c] = Math.pow(clamp(v[c] * cdl.slope[c] + cdl.offset[c], 0, 1), cdl.power[c]);
    return o;
  }
  /** Returns a new RGBA 8-bit image with the CDL applied (for previews and fitting). */
  function applyCdlToImage(cdl, img) {
    const tab = [0, 1, 2].map((c) => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) t[i] = Math.pow(clamp(i / 255 * cdl.slope[c] + cdl.offset[c], 0, 1), cdl.power[c]) * 255 + 0.5; return t; });
    const get = pixelGetter(img), px = [0, 0, 0], ch = img.channels || 4, is8 = !(img.data instanceof Float32Array || img.data instanceof Float64Array || img.data instanceof Uint16Array) && ch === 4;
    const out = new Uint8ClampedArray(img.width * img.height * 4), o = [0, 0, 0];
    for (let i = 0, n = img.width * img.height; i < n; i++) {
      if (is8) { out[i * 4] = tab[0][img.data[i * 4]]; out[i * 4 + 1] = tab[1][img.data[i * 4 + 1]]; out[i * 4 + 2] = tab[2][img.data[i * 4 + 2]]; }
      else { get(i % img.width, (i / img.width) | 0, px); applyCdl(cdl, px[0], px[1], px[2], o); out[i * 4] = o[0] * 255 + 0.5; out[i * 4 + 1] = o[1] * 255 + 0.5; out[i * 4 + 2] = o[2] * 255 + 0.5; }
      out[i * 4 + 3] = 255;
    }
    return { width: img.width, height: img.height, data: out, channels: 4 };
  }
  /**
   * Per-shot balance. `shots` is an array of frame lists (one list per clip). Returns, for each shot, the exposure
   * change in stops, the white-balance change, and a CDL that brings it to the shots' common target.
   * opts: {profile, exposure, amount (0..1, default 1)}
   */
  function balanceShots(shots, opts) {
    opts = opts || {};
    const profile = opts.profile || 'rec709', amount = clamp(opts.amount == null ? 1 : opts.amount, 0, 1);
    const ident = { slope: [1, 1, 1], offset: [0, 0, 0], power: [1, 1, 1] };
    if (shots.length < 2) return { target: null, shots: shots.map(() => ({ stops: 0, warmth: 0, tint: 0, cdl: ident, gains: [1, 1, 1] })) };
    const wmed = (vals) => { const s = vals.slice().sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
    const stats0 = shots.map((imgs) => shotStats(imgs, profile, opts.exposure));
    const targetL = wmed(stats0.map((s) => s.L));
    // measure each shot's colour cast at the common brightness, so the same pixels count in every shot
    const expCdl = (s) => gainsToCdl([0, 1, 2].map(() => clamp(Math.pow(targetL / Math.max(0.02, s.L), 3), 0.5, 2)), profile);
    const stats = shots.map((imgs, k) => Object.assign(shotStats([].concat(imgs).map((im) => applyCdlToImage(expCdl(stats0[k]), im)), profile, opts.exposure), { L: stats0[k].L }));
    const target = { L: targetL, a: wmed(stats.map((s) => s.a)), b: wmed(stats.map((s) => s.b)) };
    const lin = [0, 0, 0], linT = [0, 0, 0], Lref = 0.65;
    oklabToLin(Lref, target.a, target.b, linT);
    const Y = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const out = shots.map((imgs, k) => {
      let g = [1, 1, 1], cdl = ident;
      for (let it = 0; it < 3; it++) { // measure, correct, measure again (the display transform is not linear)
        const s = it === 0 ? stats[k] : shotStats([].concat(imgs).map((im) => applyCdlToImage(cdl, im)), profile, opts.exposure);
        const ev = clamp(Math.pow(target.L / Math.max(0.02, s.L), 3), 0.5, 2); // Oklab L ≈ cube root of luminance
        oklabToLin(Lref, s.a, s.b, lin);
        let wb = [0, 1, 2].map((c) => linT[c] / Math.max(1e-4, lin[c]));
        const y = Y(wb); wb = wb.map((x) => x / y);
        wb = wb.map((x) => clamp(x / wb[1], 0.8, 1.25) * wb[1]);
        g = g.map((x, c) => clamp(x * ev * wb[c], 0.35, 2.8));
        const ga = g.map((x) => Math.pow(x, amount));
        cdl = gainsToCdl(ga, profile);
        if (Math.abs(ev - 1) < 0.01 && wb.every((x) => Math.abs(x - 1) < 0.01)) break;
      }
      const ga = g.map((x) => Math.pow(x, amount)), yg = Y(ga);
      return { stops: Math.log2(yg), warmth: Math.log2(ga[0] / ga[2]), tint: Math.log2(ga[1] / Math.sqrt(ga[0] * ga[2])), cdl, gains: ga, neutral: stats[k].neutral };
    });
    return { target, shots: out };
  }
  /** Bakes a per-clip LUT: the shot's CDL first, then the shared LUT (for hosts without a CDL, like Premiere). */
  function composeCdlLut(cdl, lut) {
    const S = lut.size, n = S - 1, data = new Float32Array(S * S * S * 3), o = [0, 0, 0], q = [0, 0, 0];
    for (let b = 0; b < S; b++) for (let g = 0; g < S; g++) for (let r = 0; r < S; r++) {
      applyCdl(cdl, r / n, g / n, b / n, o); sampleLut(lut, o[0], o[1], o[2], q);
      const i = ((b * S + g) * S + r) * 3; data[i] = q[0]; data[i + 1] = q[1]; data[i + 2] = q[2];
    }
    return { size: S, data };
  }
  /** Resolve's CDL text: "r g b" strings. */
  const cdlStrings = (cdl) => ({ Slope: cdl.slope.map((v) => v.toFixed(5)).join(' '), Offset: cdl.offset.map((v) => v.toFixed(5)).join(' '), Power: cdl.power.map((v) => v.toFixed(5)).join(' '), Saturation: '1' });


  // ---------- automatic camera profile (1.6) ----------
  // Reads the text the editor knows about a clip (camera, gamma and colour-space notes, codec, file name) and
  // names the log profile, if it can tell. 'sure' = the log curve is named; 'likely' = the curve is named but
  // not the gamut, or only a camera that records log by default.
  const PROFILE_RULES = [
    [/(?<![a-z])s[-_ ]?log ?3/, (t) => /s[-_ ]?gamut ?3[-_. ]?cine|sgamut3cine|sg3c/.test(t) ? ['slog3_sg3c', 'sure'] : /s[-_ ]?gamut ?3|sgamut3|sg3\b/.test(t) ? ['slog3_sg3', 'sure'] : ['slog3_sg3c', 'likely']],
    [/(?<![a-z])v[-_ ]?log/, () => ['vlog', 'sure']],
    [/(?<![a-z])c[-_ ]?log ?3/, () => ['clog3', 'sure']],
    [/(?<![a-z])c[-_ ]?log ?2/, () => ['clog2', 'sure']],
    [/log ?c ?4|logc4|awg4/, () => ['logc4', 'sure']],
    [/log ?c ?3|logc3|\blog ?c\b|awg3|alexa ?wide ?gamut/, () => ['logc3', 'sure']],
    [/(?<![a-z])f[-_ ]?log ?2/, () => ['flog2', 'sure']],
    [/(?<![a-z])f[-_ ]?log/, () => ['flog', 'sure']],
    [/(?<![a-z])n[-_ ]?log/, () => ['nlog', 'sure']],
    [/apple ?log/, () => ['applelog', 'sure']],
    [/(?<![a-z])d[-_ ]?log(?! ?m)/, () => ['dlog', 'sure']],
    [/log3g10|redwidegamut|red ?wide ?gamut|ipp2/, () => ['red', 'sure']],
    [/film ?gen ?5|gen ?5 ?film|blackmagic design film|bmd ?film|bmd ?wide ?gamut/, () => ['bmdgen5', 'sure']],
    [/davinci ?intermediate|davinci ?wide ?gamut|\bdwg\b/, () => ['dwg', 'sure']],
    [/\.r3d\b|redcode/, () => ['red', 'likely']],
    [/\.braw\b|blackmagic raw/, () => ['bmdgen5', 'likely']],
    [/\.ari\b|arriraw|alexa ?35|alexa ?265/, () => ['logc4', 'likely']],
    [/\.ari\b|alexa/, () => ['logc3', 'likely']],
  ];
  function guessProfile(meta) {
    const t = [].concat(meta || []).filter((x) => typeof x === 'string').join(' | ').toLowerCase().slice(0, 20000);
    if (!t.trim()) return null;
    for (const [re, pick] of PROFILE_RULES) {
      const m = t.match(re);
      if (m) { const [key, confidence] = pick(t); return { key, confidence, why: m[0] }; }
    }
    if (/rec\.? ?709|bt\.? ?709|\bsdr\b|hlg|rec\.? ?2100/.test(t) && !/log/.test(t)) return { key: 'rec709', confidence: 'likely', why: 'Rec.709' };
    return null;
  }
  /** True when a Rec.709 frame looks like log footage (flat, washed-out, lifted blacks): a hint to pick the camera. */
  function looksLog(img) {
    const S = sampleOklab(img, makeConverter('rec709'), 20000, toLin);
    const L = Float64Array.from(S.L).sort(), q = (p) => L[Math.min(L.length - 1, Math.floor(p * L.length))];
    let c = 0; for (let i = 0; i < S.a.length; i++) c += Math.hypot(S.a[i], S.b[i]);
    const chroma = c / S.a.length, lo = q(0.02), hi = q(0.98);
    // lifted blacks (log black sits near code 0.09), no bright whites, mid-tones near log's mid-grey, little colour
    return lo > 0.12 && hi < 0.86 && q(0.5) > 0.4 && q(0.5) < 0.75 && chroma < 0.035;
  }

  const api = {
    SLIDERS, SLIDER_GROUPS, sliderDef, formatSlider, VERSION: '1.6.0', LUT_SIZES: [33, 65],
    listProfiles, makeConverter, fit, pickFrames, sampleRefs, extractPalette, paletteSamples, listTemplates, TEMPLATE_BASE, ROLE_SHARE, hexToOklab, oklabToHex, buildGrade, bakeLut, repairMonotone, lutQuality, matchScore, bakeConversionLut, toCube, identityLut,
    sampleLut, applyLutToImage, applyLutToRGBA, detectBars, linToOklab, oklabToLin, toLin, toDisp, DEFAULTS,
    listDisplays, transfer,
    RAW_SCALE, rawEncodeTable, rawToImage, rawAutoExposure, gradeRawRows, lutLookup,
    toAdobeProfile, adobeTableBlock, adobe85, md5Hex,
    guessProfile, looksLog, balanceShots, applyCdl, applyCdlToImage, composeCdlLut, cdlStrings,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.LUTrep = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
