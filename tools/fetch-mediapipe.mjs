// Fetches what people detection needs into .cache/ (not committed): Google's MediaPipe Tasks Vision runtime
// (the npm package, checked against its pinned integrity hash) and the "selfie multiclass" segmentation model.
// Both are Apache-2.0. Used by tools/build.mjs; safe to run again (it reuses the cache).
import { existsSync, mkdirSync, cpSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MEDIAPIPE_VERSION = '1.3.0';
const TARBALL = `https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-${MEDIAPIPE_VERSION}.tgz`;
const INTEGRITY = 'sha512-o6WLaHNBATRfbPJxK/gtsE8qpl4FWyyXNnDBERwRWymZ7Ep+/IcDdvj9hq0OYxotTgW1g8c2HCPRJwkFRVD1qA==';
export const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
// If Google updates the model behind this URL the build stops here; check the new model, then update the hash.
const MODEL_SHA256 = 'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0';
const FILES = ['vision_bundle.mjs', 'LICENSE', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm'];

/** Returns the folder holding the files (ready to copy to vendor/mediapipe), or throws with the reason. */
export async function fetchMediapipe(root) {
  const dir = join(root, '.cache', 'mediapipe-' + MEDIAPIPE_VERSION);
  const out = join(dir, 'files');
  mkdirSync(join(out, 'wasm'), { recursive: true });
  if (!FILES.every((f) => existsSync(join(out, f)))) {
    const res = await fetch(TARBALL);
    if (!res.ok) throw new Error(`runtime download failed (HTTP ${res.status})`);
    const tgzBuf = Buffer.from(await res.arrayBuffer());
    if ('sha512-' + createHash('sha512').update(tgzBuf).digest('base64') !== INTEGRITY) throw new Error('runtime download does not match its pinned hash');
    const tgz = join(dir, 'tasks-vision.tgz'); writeFileSync(tgz, tgzBuf);
    const x = join(dir, 'x'); rmSync(x, { recursive: true, force: true }); mkdirSync(x);
    execFileSync('tar', ['xzf', 'tasks-vision.tgz', '-C', 'x'], { cwd: dir }); // relative paths: also fine for Windows' tar
    for (const f of FILES) cpSync(join(x, 'package', f), join(out, f));
    rmSync(x, { recursive: true, force: true });
  }
  const model = join(out, 'selfie_multiclass_256x256.tflite');
  if (!existsSync(model)) {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`model download failed (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    const sha = createHash('sha256').update(buf).digest('hex');
    if (sha !== MODEL_SHA256) throw new Error(`model download does not match its pinned hash (got ${sha})`);
    writeFileSync(model, buf);
  }
  if (statSync(model).size < 4e6) throw new Error('model file is incomplete');
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fetchMediapipe(join(fileURLToPath(new URL('..', import.meta.url)))).then((d) => console.log('✓ MediaPipe files in', d), (e) => { console.error('✗', e.message); process.exit(1); });
}
