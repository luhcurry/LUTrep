// Known "grades" used to build test pairs. Each maps display RGB (0..1) to graded RGB.
const cl = (v) => Math.min(1, Math.max(0, v));
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const LOOKS = {
  'teal-orange': (r, g, b) => {
    const l = luma(r, g, b), k = (v) => cl(0.5 + (v - 0.5) * 1.25);
    return [k(r) + 0.12 * (l - 0.45), k(g) + 0.02, k(b) - 0.12 * (l - 0.45)];
  },
  'warm-fade': (r, g, b) => {
    const l = luma(r, g, b), s = 0.75, f = (v) => 0.08 + v * 0.86;
    return [f(l + (r - l) * s) + 0.04, f(l + (g - l) * s) + 0.01, f(l + (b - l) * s) - 0.04];
  },
  'cool-bleach': (r, g, b) => {
    const l = luma(r, g, b), s = 0.45, k = (v) => cl(0.5 + (v - 0.5) * 1.35);
    const sh = 0.06 * (1 - l);
    return [k(l + (r - l) * s) - sh, k(l + (g - l) * s), k(l + (b - l) * s) + sh];
  },
  'green-night': (r, g, b) => {
    const l = luma(r, g, b), d = (v) => Math.pow(cl(v), 1.3) * 0.9;
    return [d(r) * 0.92, d(g) + 0.03 * (1 - l), d(b) * 0.98 + 0.02];
  },
  // a selective look: greens and cyans pushed to teal, oranges and skin warmed, other hues left alone
  'selective-teal': (r, g, b) => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
    let h = 0;
    if (c > 1e-6) h = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
    h = (h * 60 + 360) % 360;
    const bump = (center, width) => { let d = Math.abs(h - center); if (d > 180) d = 360 - d; return Math.max(0, 1 - d / width) * Math.min(1, c * 4); };
    const teal = bump(140, 60), warm = bump(30, 25);
    return [r - 0.10 * teal + 0.06 * warm, g - 0.02 * teal + 0.01 * warm, b + 0.10 * teal - 0.05 * warm];
  },
};
export function applyLook(fn, img) {
  const d = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < d.length; i += 4) {
    const o = fn(img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255);
    d[i] = cl(o[0]) * 255 + 0.5; d[i + 1] = cl(o[1]) * 255 + 0.5; d[i + 2] = cl(o[2]) * 255 + 0.5; d[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: d, channels: 4 };
}
