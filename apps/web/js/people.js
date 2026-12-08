/*
 * LUTrep people detection (web version and Resolve panel). MIT License.
 * Finds skin and people in a picture with Google's MediaPipe "selfie multiclass" segmentation model
 * (Apache 2.0), which runs on this device; no picture leaves it. The model and its runtime (about 31 MB)
 * are only loaded the first time detection is switched on, then the browser keeps them cached.
 *
 * window.LUTrepPeople.masks(img) → {skin, subject}: Uint8Arrays (0..255) the size of img, or null on failure.
 * Model classes: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 other (accessories).
 */
(function () {
  'use strict';
  const BASE = new URL('vendor/mediapipe/', document.baseURI).href;
  let segmenter = null, loading = null;

  async function load() {
    const { FilesetResolver, ImageSegmenter } = await import(BASE + 'vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(BASE + 'wasm');
    const make = (delegate) => ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: BASE + 'selfie_multiclass_256x256.tflite', delegate },
      runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false,
    });
    try { return await make('GPU'); } catch (_) { return make('CPU'); } // no WebGL: run on the processor
  }

  /** Resamples a w×h category mask to the picture's size (nearest neighbour). */
  function resample(cat, w, h, W, H, test) {
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const sy = Math.min(h - 1, Math.floor((y + 0.5) * h / H)) * w;
      for (let x = 0; x < W; x++) if (test(cat[sy + Math.min(w - 1, Math.floor((x + 0.5) * w / W))])) out[y * W + x] = 255;
    }
    return out;
  }

  const api = {
    note: 'Finds skin and people, so skin protection only affects real skin and the match can focus on people. Runs on this device; downloads about 31 MB the first time.',
    get ready() { return !!segmenter; },
    async masks(img) {
      if (!segmenter) {
        loading = loading || load();
        try { segmenter = await loading; } catch (e) { loading = null; throw e; }
      }
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
      const res = segmenter.segment(c);
      const m = res && res.categoryMask;
      if (!m) return null;
      const cat = m.getAsUint8Array(), w = m.width, h = m.height;
      const out = {
        skin: resample(cat, w, h, img.width, img.height, (k) => k === 2 || k === 3),
        subject: resample(cat, w, h, img.width, img.height, (k) => k >= 1 && k <= 5),
      };
      try { m.close(); } catch (_) {}
      return out;
    },
  };
  window.LUTrepPeople = api;
})();
