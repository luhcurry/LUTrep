// Tests the pure-JS image codec used by the Premiere panel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../apps/premiere/js/vendor/tiny-inflate.js');
require('../apps/premiere/js/vendor/jpeg-decoder.js');
const C = require('../apps/premiere/js/codec.js');

function img(w, h) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { d[i * 4] = i % 251; d[i * 4 + 1] = (i * 7) % 256; d[i * 4 + 2] = (i * 13) % 256; d[i * 4 + 3] = 255; }
  return { width: w, height: h, data: d };
}

test('PNG encode → decode round-trips exactly', () => {
  const a = img(123, 77);
  const b = C.decode(C.encodePng(a.data, a.width, a.height));
  assert.equal(b.width, 123); assert.equal(b.height, 77);
  assert.deepEqual(Array.from(b.data), Array.from(a.data));
});

test('large PNG (multiple deflate blocks) round-trips', () => {
  const a = img(400, 300);
  const b = C.decode(C.encodePng(a.data, a.width, a.height));
  assert.deepEqual(Array.from(b.data.slice(-400)), Array.from(a.data.slice(-400)));
});

test('downscale keeps aspect ratio and limits size', () => {
  const s = C.downscale(img(1920, 1080), 640);
  assert.equal(s.width, 640); assert.equal(s.height, 360);
});

test('rejects unknown formats', () => {
  assert.throws(() => C.decode(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /PNG or JPEG/);
});

test('base64 matches Node', () => {
  for (const n of [0, 1, 2, 3, 10, 257]) {
    const b = new Uint8Array(n).map((_, i) => (i * 37) & 255);
    assert.equal(C.base64(b), Buffer.from(b).toString('base64'));
  }
});
