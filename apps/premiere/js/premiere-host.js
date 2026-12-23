/*
 * LUTrep ↔ Premiere Pro bridge (UXP, Premiere 25.6+). MIT License.
 * Every call returns {ok, ...} or {ok:false, error}; nothing here throws into the UI.
 */
(function (g) {
  'use strict';
  const ppro = require('premierepro');
  const uxp = require('uxp');
  const os = require('os');
  const fs = require('fs');
  const lfs = uxp.storage.localFileSystem;
  const formats = uxp.storage.formats;

  const isWin = () => /^win/i.test(os.platform());
  const sep = () => (isWin() ? '\\' : '/');
  const join = (...p) => p.join(sep()).replace(/[\\/]+/g, sep());

  /** Premiere's per-user folder for creative LUTs (shows up in Lumetri → Creative → Look after a restart). */
  function userLutDir() {
    const home = os.homedir();
    return isWin()
      ? join(home, 'AppData', 'Roaming', 'Adobe', 'Common', 'LUTs', 'Creative')
      : join(home, 'Library', 'Application Support', 'Adobe', 'Common', 'LUTs', 'Creative');
  }

  async function mkdirp(dir) {
    const parts = dir.split(/[\\/]/);
    let cur = parts[0]; // '' on macOS, 'C:' on Windows
    for (let i = 1; i < parts.length; i++) {
      if (!parts[i]) continue;
      cur += sep() + parts[i];
      try { await fs.lstat(cur); } catch (_) { try { await fs.mkdir(cur); } catch (e) { /* may already exist */ } }
    }
  }

  async function writeText(path, text) {
    try { await fs.writeFile(path, text, { encoding: 'utf-8' }); return; } catch (e1) {
      await fs.writeFile('file:' + path, text, { encoding: 'utf-8' });
    }
  }

  const safeName = (s) => String(s || 'look').replace(/[^a-zA-Z0-9 _.-]+/g, '').trim().slice(0, 40) || 'look';

  async function context() {
    const project = await ppro.Project.getActiveProject();
    if (!project) throw new Error('Open a project first.');
    const seq = await project.getActiveSequence();
    if (!seq) throw new Error('Open a sequence first.');
    return { project, seq };
  }

  async function selectedVideoClips(seq) {
    const sel = await seq.getSelection();
    const items = sel ? await sel.getTrackItems() : [];
    const out = [];
    for (const it of items || []) {
      if (!it || typeof it.getComponentChain !== 'function') continue;
      try {
        const chain = await it.getComponentChain();
        const n = chain.getComponentCount ? await chain.getComponentCount() : 0;
        let isVideo = false;
        for (let i = 0; i < n && !isVideo; i++) {
          const m = await (await chain.getComponentAtIndex(i)).getMatchName();
          if (/Motion|Opacity/i.test(m)) isVideo = true;
        }
        if (isVideo) out.push({ item: it, chain, count: n, name: await it.getName() });
      } catch (_) { /* not a video clip */ }
    }
    return out;
  }

  /** Text Premiere knows about a clip that may name its camera and log curve (for the automatic camera profile). */
  async function clipMeta(c) {
    const out = [c.name];
    try {
      const pi = typeof c.item.getProjectItem === 'function' ? await c.item.getProjectItem() : null;
      if (!pi) return out;
      let clip = null;
      try { clip = ppro.ClipProjectItem && ppro.ClipProjectItem.cast ? ppro.ClipProjectItem.cast(pi) : null; } catch (_) {}
      if (clip) {
        try { const f = await clip.getMediaFilePath(); if (f) out.push(String(f).split(/[\\/]/).pop()); } catch (_) {}
        try { const ii = clip.getFootageInterpretation ? await clip.getFootageInterpretation() : null; if (ii && ii.getInputColorSpace) out.push(String(await ii.getInputColorSpace())); } catch (_) {}
      }
      try {
        const x = ppro.Metadata && ppro.Metadata.getXMPMetadata ? await ppro.Metadata.getXMPMetadata(pi) : '';
        if (typeof x === 'string') { // only the fields that name the camera, gamma or colour space
          const re = /<?(?:[\w]+:)?(Make|Model|\w*Gamma\w*|\w*ColorPrimaries\w*|\w*ColorSpace\w*|\w*Gamut\w*)(?:="([^"]{1,80})"|>([^<]{1,80})<)/gi;
          let m, n = 0;
          while ((m = re.exec(x.slice(0, 400000))) && n++ < 40) out.push(m[1] + ' ' + (m[2] || m[3]));
        }
      } catch (_) {}
    } catch (_) {}
    return out;
  }

  /** A clip's name and start time: enough to find the same clip in the selection again. */
  async function clipKey(c) {
    let t = 0; try { const s = await c.item.getStartTime(); t = s && typeof s.seconds === 'number' ? s.seconds : 0; } catch (_) {}
    return c.name + '@' + t.toFixed(3);
  }

  /** Adds a Lumetri Color effect to a clip with its Look set to `file`. Returns true when it worked. */
  async function addLumetriLook(project, c, file) {
    const lumetri = await ppro.VideoFilterFactory.createComponent('AE.ADBE Lumetri');
    let okAppend = false;
    project.lockedAccess(() => {
      okAppend = project.executeTransaction((ca) => { ca.addAction(c.chain.createAppendComponentAction(lumetri)); }, 'LUTrep: add Lumetri Color');
    });
    if (!okAppend) return false;
    const chain = await c.item.getComponentChain();
    const n = await chain.getComponentCount();
    const comp = await chain.getComponentAtIndex(n - 1);
    let param = null;
    for (let i = 0; i < comp.getParamCount(); i++) {
      const p = comp.getParam(i);
      if (/^\s*look\s*$/i.test(p.displayName || '')) { param = p; break; }
    }
    let okSet = false;
    if (param) {
      try {
        const kf = param.createKeyframe(file);
        project.lockedAccess(() => {
          okSet = project.executeTransaction((ca) => { ca.addAction(param.createSetValueAction(kf, true)); }, 'LUTrep: set Look');
        });
      } catch (_) { okSet = false; }
    }
    if (okSet) return true;
    // Could not set the Look: remove the empty Lumetri again so the clip is left as it was.
    project.lockedAccess(() => {
      project.executeTransaction((ca) => { ca.addAction(chain.createRemoveComponentAction(comp)); }, 'LUTrep: undo');
    });
    return false;
  }

  /** Exports the sequence frame at `time` (a TickTime) as PNG bytes. */
  async function exportFrameAt(seq, time) {
    const size = await seq.getFrameSize();
    const tmp = await lfs.getTemporaryFolder();
    const stamp = 'lutrep_frame_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
    const folder = tmp.nativePath.endsWith(sep()) ? tmp.nativePath : tmp.nativePath + sep();
    const ok = await ppro.Exporter.exportSequenceFrame(seq, time, stamp + '.png', folder, Math.round(size.width), Math.round(size.height));
    if (!ok) throw new Error('Premiere could not export the frame.');
    // Premiere may take a moment to write the file, and some versions add a second ".png".
    let entry = null;
    for (let i = 0; i < 40 && !entry; i++) {
      const entries = await tmp.getEntries();
      entry = entries.find((e) => e.isFile && e.name.startsWith(stamp));
      if (!entry) await new Promise((r) => setTimeout(r, 150));
    }
    if (!entry) throw new Error('Exported frame not found.');
    const buf = await entry.read({ format: formats.binary });
    try { await entry.delete(); } catch (_) {}
    return new Uint8Array(buf);
  }

  const host = {
    name: 'Premiere Pro',

    async status() {
      try {
        const { seq } = await context();
        const clips = await selectedVideoClips(seq);
        return { ok: true, clip: clips.length ? clips[0].name + (clips.length > 1 ? ` +${clips.length - 1}` : '') : seq.name };
      } catch (e) { return { ok: false, error: e.message }; }
    },

    /** Exports the sequence frame under the playhead as PNG bytes. */
    async grabFrame() {
      try {
        const { seq } = await context();
        const bytes = await exportFrameAt(seq, await seq.getPlayerPosition());
        let meta = [];
        try { const clips = await selectedVideoClips(seq); if (clips.length === 1) meta = await clipMeta(clips[0]); } catch (_) {}
        return { ok: true, bytes, clip: seq.name, meta };
      } catch (e) { return { ok: false, error: e.message }; }
    },

    /**
     * Candidate frames for "Pick frames for me": the middle of each selected clip (2 or more selected), frames
     * across the selected clip (1 selected), or frames across the whole sequence (none selected).
     * The panel then chooses the most useful ones and skips fades and titles.
     */
    async pickFrames(opts) {
      try {
        const count = Math.max(2, Math.min(16, (opts && opts.count) || 10));
        const { seq } = await context();
        const clips = await selectedVideoClips(seq);
        const secs = (t) => (t && typeof t.seconds === 'number' ? t.seconds : 0);
        let times = [], where = seq.name;
        const keys = [], names = [], metas = [];
        if (clips.length > 1) { // one frame from the middle of each clip; the key lets per-shot balance find the clip again
          for (const c of clips.slice(0, count)) {
            const a = secs(await c.item.getStartTime());
            times.push((a + secs(await c.item.getEndTime())) / 2); keys.push(await clipKey(c)); names.push(c.name); metas.push(await clipMeta(c));
          }
          where = clips.length + ' selected clips';
        } else {
          let a = 0, b = secs(await seq.getEndTime());
          if (clips.length === 1) { a = secs(await clips[0].item.getStartTime()); b = secs(await clips[0].item.getEndTime()); where = clips[0].name; const m = await clipMeta(clips[0]); for (let k = 0; k < count; k++) metas.push(m); }
          for (let k = 0; k < count; k++) times.push(a + (b - a) * (k + 0.5) / count);
        }
        const out = [];
        for (let k = 0; k < times.length; k++) {
          const t = times[k];
          try {
            const bytes = await exportFrameAt(seq, ppro.TickTime.createWithSeconds(t));
            const m = Math.floor(t / 60), s2 = Math.floor(t % 60);
            out.push({ bytes, clip: names[k] || where, key: keys[k] || '', meta: metas[k] || [], tc: m + ':' + String(s2).padStart(2, '0') });
          } catch (_) { /* skip a frame that won't export */ }
        }
        if (!out.length) throw new Error('Could not export any frames from this sequence.');
        return { ok: true, frames: out };
      } catch (e) { return { ok: false, error: e.message }; }
    },

    /** Lets the user pick an image file; returns its bytes. */
    async pickImage() {
      try {
        const f = await lfs.getFileForOpening({ types: ['png', 'jpg', 'jpeg'] });
        if (!f) return { ok: false, canceled: true };
        return { ok: true, bytes: new Uint8Array(await f.read({ format: formats.binary })), name: f.name };
      } catch (e) { return { ok: false, error: e.message }; }
    },

    async saveCube(cube, name) {
      try {
        const f = await lfs.getFileForSaving(safeName(name) + '.cube', { types: ['cube'] });
        if (!f) return { ok: false, canceled: true };
        await f.write(cube, { format: formats.utf8 });
        return { ok: true, file: f.nativePath };
      } catch (e) { return { ok: false, error: e.message }; }
    },

    /**
     * Saves the LUT into Premiere's creative LUT folder, then (experimental) adds a Lumetri Color
     * effect to each selected clip with its Look set to that LUT.
     */
    async applyLut(cube, label, opts) {
      opts = opts || {};
      let file;
      try {
        const dir = userLutDir();
        await mkdirp(dir);
        file = join(dir, 'LUTrep - ' + safeName(label) + ' ' + Date.now().toString(36) + '.cube');
        await writeText(file, cube);
      } catch (e) { return { ok: false, error: 'Could not save the LUT: ' + e.message }; }
      try { await navigator.clipboard.writeText(file); } catch (_) {}

      if (!opts.autoApply) return { ok: true, file, applied: 0, manual: true };

      try {
        const { project, seq } = await context();
        const clips = await selectedVideoClips(seq);
        if (!clips.length) return { ok: true, file, applied: 0, manual: true, note: 'No clip selected.' };
        let applied = 0;
        for (const c of clips) if (await addLumetriLook(project, c, file)) applied++;
        return { ok: true, file, applied, manual: applied === 0 };
      } catch (e) {
        return { ok: true, file, applied: 0, manual: true, note: e.message };
      }
    },

    /**
     * 1.6 per-shot balance: each selected clip gets its own LUT (its shot's correction, then the shared look).
     * shots: [{key, cube}]; `shared` is the plain LUT for selected clips that have no frame.
     */
    async applyShots(shots, shared, label) {
      try {
        const dir = userLutDir(); await mkdirp(dir);
        const stamp = Date.now().toString(36), files = {};
        const save = async (cube, tag) => { const f = join(dir, 'LUTrep - ' + safeName(label) + ' ' + tag + ' ' + stamp + '.cube'); await writeText(f, cube); return f; };
        const { project, seq } = await context();
        const clips = await selectedVideoClips(seq);
        if (!clips.length) return { ok: false, error: 'Select the clips in your timeline first, then Apply. Each one gets its own evened-out LUT.' };
        let applied = 0, plain = 0, k = 0;
        for (const c of clips) {
          const key = await clipKey(c), s = shots.find((x) => x.key === key);
          const tag = s ? 'shot ' + (++k) : 'all';
          if (!files[tag]) files[tag] = await save(s ? s.cube : shared, tag);
          if (await addLumetriLook(project, c, files[tag])) { applied++; if (!s) plain++; }
        }
        return { ok: true, applied, plain, files: Object.values(files) };
      } catch (e) { return { ok: false, error: e.message }; }
    },

    lutFolder: userLutDir,
  };

  g.lutrepHost = host;
})(typeof window !== 'undefined' ? window : globalThis);
