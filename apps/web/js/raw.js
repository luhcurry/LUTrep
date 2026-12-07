/* LUTrep: camera RAW decoding for the web version (MIT License).
   Loads LibRaw (WebAssembly, runs in a Web Worker) only when a RAW file is opened. */
const RAW_EXT = /\.(3fr|ari|arw|bay|cap|cr2|cr3|crw|dcr|dcs|dng|drf|eip|erf|fff|iiq|k25|kdc|mdc|mef|mos|mrw|nef|nrw|orf|pef|ptx|pxn|r3d|raf|raw|rw2|rwl|rwz|sr2|srf|srw|x3f)$/i;

let LibRawClass = null;
async function load() {
  if (!LibRawClass) LibRawClass = (await import('../vendor/libraw/index.js')).default;
  return LibRawClass;
}

window.LUTrepRaw = {
  isRawName: (name) => RAW_EXT.test(name || ''),
  /**
   * Decodes a RAW file to linear 16-bit RGB with sRGB/Rec.709 primaries and the camera's white balance.
   * @param {Blob} file
   * @param {{half?: boolean}} opts  half = quick half-size decode for previews
   * @returns {Promise<{width:number, height:number, data:Uint16Array, camera:string}>}
   */
  async decode(file, opts) {
    const LibRaw = await load();
    const raw = new LibRaw();
    try {
      await raw.open(new Uint8Array(await file.arrayBuffer()), {
        halfSize: !!(opts && opts.half), userQual: opts && opts.half ? 0 : 3,
        outputBps: 16, gamm: [1, 1], noAutoBright: true, useCameraWb: true, outputColor: 1, highlight: 0,
      });
      const meta = (await raw.metadata()) || {};
      const img = await raw.imageData();
      if (!img || !img.data || img.colors !== 3 || img.bits !== 16) throw new Error('this RAW format could not be decoded');
      const camera = [meta.camera_make, meta.camera_model].filter(Boolean).join(' ').trim();
      // full-size dimensions (half-size decodes are smaller; some formats ignore halfSize)
      let fullWidth = meta.width || img.width, fullHeight = meta.height || img.height;
      if ((fullWidth > fullHeight) !== (img.width > img.height)) [fullWidth, fullHeight] = [fullHeight, fullWidth];
      return { width: img.width, height: img.height, data: img.data, camera, fullWidth, fullHeight };
    } finally {
      raw.dispose();
    }
  },
};
