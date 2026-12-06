/*
 * LUTrep image codec for UXP panels (MIT License).
 * UXP has no canvas pixel access, so images are decoded and encoded in plain JS:
 *   - PNG decode (8/16-bit, grey/RGB/palette/alpha, non-interlaced) using tiny-inflate
 *   - JPEG decode using jpeg-js
 *   - PNG encode (uncompressed deflate blocks) for previews shown through <img src="data:...">
 */
(function (g) {
  'use strict';

  const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

  function isPng(b) { return SIG.every((v, i) => b[i] === v); }
  function isJpeg(b) { return b[0] === 0xff && b[1] === 0xd8; }

  function decodePng(bytes) {
    let o = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, palette = null, trns = null;
    const idat = [];
    while (o < bytes.length) {
      const len = u32(bytes, o), kind = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
      const d = bytes.subarray(o + 8, o + 8 + len);
      if (kind === 'IHDR') { w = u32(d, 0); h = u32(d, 4); depth = d[8]; type = d[9]; interlace = d[12]; }
      else if (kind === 'PLTE') palette = d;
      else if (kind === 'tRNS') trns = d;
      else if (kind === 'IDAT') idat.push(d);
      else if (kind === 'IEND') break;
      o += 12 + len;
    }
    if (interlace) throw new Error('Interlaced PNGs are not supported — re-save the image without interlacing.');
    const chans = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    if (!chans || ![1, 2, 4, 8, 16].includes(depth)) throw new Error('Unsupported PNG format.');
    let total = 0; for (const c of idat) total += c.length;
    const z = new Uint8Array(total); let p = 0; for (const c of idat) { z.set(c, p); p += c.length; }
    const bpp = Math.max(1, (chans * depth) >> 3);            // bytes per pixel (for filtering)
    const stride = Math.ceil((w * chans * depth) / 8);
    const raw = new Uint8Array((stride + 1) * h);
    g.tinyInflate(z.subarray(2, z.length - 4), raw);           // strip zlib header + adler32
    // un-filter
    const cur = new Uint8Array(stride), prev = new Uint8Array(stride), lines = new Uint8Array(stride * h);
    for (let y = 0; y < h; y++) {
      const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
        let v = src[x];
        if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        cur[x] = v & 255;
      }
      lines.set(cur, y * stride); prev.set(cur);
    }
    // to RGBA8
    const out = new Uint8ClampedArray(w * h * 4);
    const sample = (row, i) => { // i = sample index in row
      if (depth === 8) return row[i];
      if (depth === 16) return row[i * 2];
      const per = 8 / depth, byte = row[(i / per) | 0], shift = (per - 1 - (i % per)) * depth;
      const v = (byte >> shift) & ((1 << depth) - 1);
      return type === 3 ? v : Math.round((v * 255) / ((1 << depth) - 1));
    };
    for (let y = 0; y < h; y++) {
      const row = lines.subarray(y * stride, (y + 1) * stride);
      for (let x = 0; x < w; x++) {
        const q = (y * w + x) * 4;
        if (type === 2 || type === 6) {
          out[q] = sample(row, x * chans); out[q + 1] = sample(row, x * chans + 1); out[q + 2] = sample(row, x * chans + 2);
          out[q + 3] = type === 6 ? sample(row, x * chans + 3) : 255;
        } else if (type === 0 || type === 4) {
          const v = sample(row, x * chans); out[q] = out[q + 1] = out[q + 2] = v; out[q + 3] = type === 4 ? sample(row, x * chans + 1) : 255;
        } else {
          const i = sample(row, x); out[q] = palette[i * 3]; out[q + 1] = palette[i * 3 + 1]; out[q + 2] = palette[i * 3 + 2];
          out[q + 3] = trns && i < trns.length ? trns[i] : 255;
        }
      }
    }
    return { width: w, height: h, data: out, channels: 4 };
  }

  function decodeJpeg(bytes) {
    const r = g.jpegDecode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    return { width: r.width, height: r.height, data: new Uint8ClampedArray(r.data.buffer, r.data.byteOffset, r.data.length), channels: 4 };
  }

  function decode(bytes) {
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (isPng(bytes)) return decodePng(bytes);
    if (isJpeg(bytes)) return decodeJpeg(bytes);
    throw new Error('Please use a PNG or JPEG image.');
  }

  /** Box-filter downscale so the longest side is at most maxSide. */
  function downscale(img, maxSide) {
    const s = Math.min(1, maxSide / Math.max(img.width, img.height));
    if (s >= 1) return img;
    const W = Math.max(1, Math.round(img.width * s)), H = Math.max(1, Math.round(img.height * s));
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const y0 = Math.floor(y / s), y1 = Math.min(img.height, Math.max(y0 + 1, Math.floor((y + 1) / s)));
      for (let x = 0; x < W; x++) {
        const x0 = Math.floor(x / s), x1 = Math.min(img.width, Math.max(x0 + 1, Math.floor((x + 1) / s)));
        let r = 0, gg = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
          const i = (yy * img.width + xx) * 4; r += img.data[i]; gg += img.data[i + 1]; b += img.data[i + 2]; n++;
        }
        const q = (y * W + x) * 4; out[q] = r / n; out[q + 1] = gg / n; out[q + 2] = b / n; out[q + 3] = 255;
      }
    }
    return { width: W, height: H, data: out, channels: 4 };
  }

  // ---- PNG encoder (RGB, stored deflate blocks) ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b, s, e) { let c = 0xffffffff; for (let i = s; i < e; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  function encodePng(rgba, w, h) {
    const stride = w * 3 + 1, raw = new Uint8Array(stride * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, o = y * stride + 1 + x * 3; raw[o] = rgba[i]; raw[o + 1] = rgba[i + 1]; raw[o + 2] = rgba[i + 2];
    }
    const nBlocks = Math.ceil(raw.length / 65535) || 1;
    const zlen = 2 + raw.length + nBlocks * 5 + 4, z = new Uint8Array(zlen);
    z[0] = 0x78; z[1] = 0x01; let p = 2, a = 1, bsum = 0;
    for (let k = 0; k < nBlocks; k++) {
      const s = k * 65535, e = Math.min(raw.length, s + 65535), n = e - s;
      z[p++] = k === nBlocks - 1 ? 1 : 0; z[p++] = n & 255; z[p++] = n >> 8; z[p++] = ~n & 255; z[p++] = (~n >> 8) & 255;
      z.set(raw.subarray(s, e), p); p += n;
    }
    for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; bsum = (bsum + a) % 65521; }
    z[p++] = bsum >> 8; z[p++] = bsum & 255; z[p++] = a >> 8; z[p++] = a & 255;
    const chunk = (type, data) => {
      const c = new Uint8Array(12 + data.length), v = new DataView(c.buffer);
      v.setUint32(0, data.length); for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i);
      c.set(data, 8); v.setUint32(8 + data.length, crc32(c, 4, 8 + data.length)); return c;
    };
    const ihdr = new Uint8Array(13), iv = new DataView(ihdr.buffer);
    iv.setUint32(0, w); iv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 2;
    const parts = [new Uint8Array(SIG), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
    let len = 0; for (const q of parts) len += q.length;
    const out = new Uint8Array(len); let o = 0; for (const q of parts) { out.set(q, o); o += q.length; }
    return out;
  }

  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function base64(bytes) {
    let s = '', i = 0;
    for (; i + 2 < bytes.length; i += 3) { const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]; s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63]; }
    if (i < bytes.length) { const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8); s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + '='; }
    return s;
  }
  const toDataUrl = (rgba, w, h) => 'data:image/png;base64,' + base64(encodePng(rgba, w, h));

  const api = { decode, decodePng, decodeJpeg, downscale, encodePng, base64, toDataUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  g.GLCodec = api;
})(typeof window !== 'undefined' ? window : globalThis);
