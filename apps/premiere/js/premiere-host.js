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
        return { ok: true, bytes, clip: seq.name };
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
        if (clips.length > 1) {
          for (const c of clips.slice(0, count)) times.push((secs(await c.item.getStartTime()) + secs(await c.item.getEndTime())) / 2);
          where = clips.length + ' selected clips';
        } else {
          let a = 0, b = secs(await seq.getEndTime());
          if (clips.length === 1) { a = secs(await clips[0].item.getStartTime()); b = secs(await clips[0].item.getEndTime()); where = clips[0].name; }
          for (let k = 0; k < count; k++) times.push(a + (b - a) * (k + 0.5) / count);
        }
        const out = [];
        for (const t of times) {
          try {
            const bytes = await exportFrameAt(seq, ppro.TickTime.createWithSeconds(t));
            const m = Math.floor(t / 60), s2 = Math.floor(t % 60);
            out.push({ bytes, clip: where, tc: m + ':' + String(s2).padStart(2, '0') });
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
        for (const c of clips) {
          const lumetri = await ppro.VideoFilterFactory.createComponent('AE.ADBE Lumetri');
          let okAppend = false;
          project.lockedAccess(() => {
            okAppend = project.executeTransaction((ca) => { ca.addAction(c.chain.createAppendComponentAction(lumetri)); }, 'LUTrep: add Lumetri Color');
          });
          if (!okAppend) continue;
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
          if (okSet) { applied++; continue; }
          // Could not set the Look: remove the empty Lumetri again so the clip is left as it was.
          project.lockedAccess(() => {
            project.executeTransaction((ca) => { ca.addAction(chain.createRemoveComponentAction(comp)); }, 'LUTrep: undo');
          });
        }
        return { ok: true, file, applied, manual: applied === 0 };
      } catch (e) {
        return { ok: true, file, applied: 0, manual: true, note: e.message };
      }
    },

    lutFolder: userLutDir,
  };

  g.lutrepHost = host;
})(typeof window !== 'undefined' ? window : globalThis);
