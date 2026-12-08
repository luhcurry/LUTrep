/* LUTrep panel for Premiere Pro (UXP). MIT License. */
(function () {
  'use strict';
  const GL = window.LUTrep, codec = window.GLCodec, host = window.lutrepHost;
  const $ = (id) => document.getElementById(id);
  const PREVIEW_MAX = 560;

  const state = {
    settings: Object.assign({}, GL.DEFAULTS, { exposure: 0 }),
    draft: null, undo: null, holding: false, // draft: slider values not applied yet; undo: settings before the last Apply
    refs: [], refMode: 'single', refView: 0, // refs: [{img, thumb, name, weight}]
    frame: null, model: null, lut: null, lutSize: 33,
    frames: [], cur: 0, // footage frames from one or more shots: [{img, thumb, label, short, auto}]
    views: { before: null, after: null, ref: null }, view: 'after',
  };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('lutrep.' + k); return v == null ? d : v; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('lutrep.' + k, v); } catch (_) {} },
  };

  function msg(text, kind) { const m = $('msg'); m.textContent = text || ''; m.className = 'small ' + (kind || 'muted'); }
  function flash(btn) { btn.classList.add('done'); setTimeout(() => btn.classList.remove('done'), 900); }
  async function busy(btn, label, fn) { // a "working" label while it runs, a green flash when it worked
    const old = btn.textContent; btn.textContent = label; btn.disabled = true;
    let ok = false;
    try { ok = await fn(); } finally { btn.textContent = old; btn.disabled = false; if (typeof updateButtons === 'function') updateButtons(); }
    if (ok) flash(btn);
  }
  const show = (el, on) => { el.classList.toggle('hidden', !on); };

  // ------------------------------------------------------------ controls
  const sel = $('profile');
  for (const p of GL.listProfiles()) { const o = document.createElement('option'); o.value = p.key; o.textContent = p.label; sel.appendChild(o); }
  sel.value = 'rec709';
  function updateExposure() { // exposure only applies to log footage
    const d = defs.find((x) => x.def.key === 'exposure'); if (!d) return;
    if (sel.value === 'rec709' && state.settings.exposure) { state.settings.exposure = 0; state.draft.exposure = 0; d.input.value = 0; d.update(); }
    show(d.input.parentNode, sel.value !== 'rec709');
  }
  sel.addEventListener('change', () => { updateExposure(); refit(); });

  state.draft = Object.assign({}, state.settings);
  const defs = [];
  function makeSlider(def, parent) {
    const wrap = document.createElement('div'); wrap.className = 'slider';
    const line = document.createElement('div'); line.className = 'top-line';
    const label = document.createElement('span'); label.textContent = def.label;
    const out = document.createElement('span'); out.className = 'muted';
    line.appendChild(label); line.appendChild(out); wrap.appendChild(line);
    const input = document.createElement('input');
    input.type = 'range'; input.min = def.min; input.max = def.max; input.step = def.step; input.value = state.settings[def.key];
    wrap.appendChild(input);
    if (def.ends) {
      const ends = document.createElement('div'); ends.className = 'ends';
      for (const e of def.ends) { const s = document.createElement('span'); s.textContent = e; ends.appendChild(s); }
      wrap.appendChild(ends);
    }
    if (def.tip) wrap.title = def.tip;
    const d = { def, input, update: () => {
      out.textContent = GL.formatSlider(def, Number(input.value));
      out.className = Number(input.value) !== state.settings[def.key] ? 'changed' : 'muted';
    } };
    const onChange = () => { state.draft[def.key] = Number(input.value); d.update(); updateApplyBar(); };
    input.addEventListener('input', onChange); input.addEventListener('change', onChange);
    d.update(); defs.push(d); parent.appendChild(wrap);
  }
  // sliders in folding groups (open/closed remembered); settings that need people detection are left out here
  for (const grp of GL.SLIDER_GROUPS) {
    const b = document.createElement('button'); b.className = 'grp'; b.setAttribute('data-group', grp.key);
    const body = document.createElement('div'); body.className = 'grpbody'; body.setAttribute('data-body', grp.key);
    for (const k of grp.keys) if (!GL.sliderDef(k).needs) makeSlider(GL.sliderDef(k), body);
    $('groups').appendChild(b); $('groups').appendChild(body);
  }
  document.querySelectorAll('.grp').forEach((b) => {
    const key = b.getAttribute('data-group'), label = key === 'output' ? 'Output' : GL.SLIDER_GROUPS.find((g) => g.key === key).label;
    const body = document.querySelector('[data-body="' + key + '"]');
    const set = (open) => { show(body, open); b.textContent = (open ? '▾ ' : '▸ ') + label; store.set('group.' + key, open ? '1' : '0'); };
    set(store.get('group.' + key, key === 'output' ? '0' : '1') === '1');
    b.addEventListener('click', () => set(body.classList.contains('hidden')));
  });
  const engSel = $('engine');
  engSel.value = store.get('engine', 'new') === 'classic' ? 'classic' : 'new';
  state.settings.engine = engSel.value;
  engSel.addEventListener('change', () => { state.settings.engine = engSel.value; state.draft.engine = engSel.value; store.set('engine', engSel.value); rebuild(); });
  const sizeSel = $('lutSize');
  sizeSel.value = store.get('lutSize', '33') === '65' ? '65' : '33';
  state.lutSize = Number(sizeSel.value);
  sizeSel.addEventListener('change', () => { state.lutSize = Number(sizeSel.value); store.set('lutSize', sizeSel.value); });
  $('resetBtn').addEventListener('click', () => { // a reset waits for Apply like any other change
    Object.assign(state.draft, GL.DEFAULTS, { exposure: 0, engine: state.settings.engine });
    syncSliders(); updateApplyBar();
  });
  // ------------------------------------------------------------ Apply / Undo (the preview holds until Apply)
  function syncSliders() { defs.forEach((d) => { d.input.value = state.draft[d.def.key]; d.update(); }); }
  const pendingKeys = () => defs.map((d) => d.def.key).filter((k) => state.draft[k] !== state.settings[k]);
  function updateApplyBar() {
    const n = pendingKeys().length;
    $('applyBar').classList.toggle('pending', n > 0);
    $('abTitle').textContent = n ? n + (n === 1 ? ' change' : ' changes') + ' not applied' : 'Preview up to date';
    $('abNote').textContent = n ? 'The preview holds until you apply' : (state.undo ? 'Undo goes back to your previous settings' : 'Move a slider, then Apply');
    $('applyChanges').disabled = n === 0; $('undoBtn').disabled = !state.undo;
  }
  function commit(next) {
    const needsRefit = defs.some((d) => d.def.refit && next[d.def.key] !== state.settings[d.def.key]);
    Object.assign(state.settings, next); state.draft = Object.assign({}, state.settings);
    syncSliders(); updateApplyBar();
    needsRefit ? refit() : rebuild();
  }
  $('applyChanges').addEventListener('click', () => {
    if (!pendingKeys().length) return;
    state.undo = Object.assign({}, state.settings);
    commit(state.draft); flash($('applyChanges'));
  });
  $('undoBtn').addEventListener('click', () => { if (!state.undo) return; const back = state.undo; state.undo = null; commit(back); });

  let timer = null;
  function schedule(fn) { clearTimeout(timer); timer = setTimeout(fn, 120); }

  // ------------------------------------------------------------ images
  function load(bytes) { return codec.downscale(codec.decode(bytes), 640); }

  // ------------------------------------------------------------ references (Single or Multi)
  const MAX_REFS = 6, WEIGHTS = [1, 2, 0.5];
  const activeRefs = () => (state.refMode === 'multi' ? state.refs.filter((r) => r.weight > 0) : state.refs.slice(0, 1).map((r) => Object.assign({}, r, { weight: 1 })));
  const refName = () => { const r = state.refs[0]; if (!r) return 'reference'; return state.refMode === 'multi' && state.refs.length > 1 ? r.name + '_+' + (state.refs.length - 1) : r.name; };
  async function pickRef(replaceFirst) {
    const r = await host.pickImage();
    if (!r.ok) { if (!r.canceled) msg(r.error, 'err'); return; }
    try {
      const img = load(r.bytes), t = codec.downscale(img, 360);
      const ref = { img, thumb: codec.toDataUrl(t.data, t.width, t.height), name: (r.name || 'reference').replace(/\.[^.]+$/, ''), weight: 1 };
      if (replaceFirst) { state.refs[0] = ref; state.refView = 0; }
      else { if (state.refs.length >= MAX_REFS) { msg('Up to ' + MAX_REFS + ' stills. Remove one to add another.', 'err'); return; } state.refs.push(ref); state.refView = state.refs.length - 1; }
      state.views.ref = null; msg('');
      renderRefs(); refit();
    } catch (e) { msg('Could not read that image: ' + e.message, 'err'); }
  }
  function renderRefs() {
    const multi = state.refMode === 'multi';
    $('modeSingle').classList.toggle('active', !multi); $('modeMulti').classList.toggle('active', multi);
    show($('singleBox'), !multi); show($('multiBox'), multi);
    const first = state.refs[0];
    $('refName').textContent = first ? first.name : 'The look you want (PNG or JPEG screenshot)';
    if (first) $('refThumb').src = first.thumb; show($('refThumb'), !!first);
    const list = $('refList'); while (list.firstChild) list.removeChild(list.firstChild);
    state.refs.forEach((r, i) => {
      const row = document.createElement('div'); row.className = 'refrow' + (i === state.refView ? ' active' : '');
      const img = document.createElement('img'); img.src = r.thumb; row.appendChild(img);
      const name = document.createElement('div'); name.className = 'name small' + (r.weight ? '' : ' muted'); name.textContent = r.name; row.appendChild(name);
      const w = document.createElement('button'); w.textContent = r.weight ? r.weight + '×' : 'off'; w.title = 'How much this still counts';
      w.addEventListener('click', () => { const k = WEIGHTS.indexOf(r.weight); r.weight = k < 0 || k === WEIGHTS.length - 1 ? (r.weight === 0 ? 1 : 0) : WEIGHTS[k + 1]; renderRefs(); refit(); });
      const x = document.createElement('button'); x.textContent = '×'; x.title = 'Remove';
      x.addEventListener('click', () => { state.refs.splice(i, 1); state.refView = Math.max(0, Math.min(state.refView, state.refs.length - 1)); state.views.ref = null; renderRefs(); refit(); });
      img.addEventListener('click', () => { state.refView = i; state.views.ref = null; renderRefs(); setView('ref'); });
      row.appendChild(w); row.appendChild(x); list.appendChild(row);
    });
    $('addRefBtn').disabled = state.refs.length >= MAX_REFS;
  }
  function setRefMode(mode) {
    state.refMode = mode; store.set('refMode', mode);
    if (mode === 'single') state.refView = 0;
    state.views.ref = null; renderRefs(); refit();
  }
  $('modeSingle').addEventListener('click', () => setRefMode('single'));
  $('modeMulti').addEventListener('click', () => setRefMode('multi'));
  $('refBtn').addEventListener('click', () => pickRef(true));
  $('addRefBtn').addEventListener('click', () => pickRef(false));

  const MAX_FRAMES = 12;
  /** "Added 4 frames. Skipped 3: too dark, title card." */
  function pickMessage(pick) {
    const n = pick.picked.length, sk = pick.skipped.length;
    const why = sk ? ' Skipped ' + sk + ': ' + Array.from(new Set(pick.skipped.map((x) => x.reason))).join(', ') + '.' : '';
    if (!n) return 'No new frames to add.' + why;
    return 'Added ' + n + (n === 1 ? ' frame.' : ' frames.') + why;
  }
  const shortName = (label) => String(label || 'frame').replace(/^Frame from “(.*)”$/, '$1').replace(/\.[^.]+$/, '').slice(0, 12);
  /** how: 'replace' (start again with this frame) or 'add' (one more shot for the same LUT). */
  async function setFrame(bytes, label, how, auto, short) {
    try {
      const img = load(bytes), t = codec.downscale(img, 160);
      const f = { img, thumb: codec.toDataUrl(t.data, t.width, t.height), label, short: short || shortName(label), auto: !!auto };
      if (how === 'add' && state.frames.length) {
        if (state.frames.length >= MAX_FRAMES) { msg('Up to ' + MAX_FRAMES + ' frames. Remove one to add another.', 'err'); return; }
        state.frames.push(f);
      } else state.frames = [f];
      selectFrame(state.frames.length - 1, true);
      refit();
    } catch (e) { msg('Could not read the frame: ' + e.message, 'err'); }
  }
  function selectFrame(i, quiet) {
    state.cur = Math.max(0, Math.min(i, state.frames.length - 1));
    const f = state.frames[state.cur];
    state.frame = f ? f.img : null;
    $('frameInfo').textContent = f ? f.label + ' · ' + f.img.width + '×' + f.img.height + (state.frames.length > 1 ? ' · ' + state.frames.length + ' frames' : '') : 'No frame yet.';
    renderFrames();
    if (!quiet) showFrame();
  }
  function renderFrames() {
    const n = state.frames.length, tiles = $('frameTiles');
    show($('frameStrip'), n > 0);
    while (tiles.firstChild) tiles.removeChild(tiles.firstChild);
    state.frames.forEach((f, i) => {
      const t = document.createElement('div'); t.className = 'frametile' + (n > 1 && i === state.cur ? ' active' : '');
      const img = document.createElement('img'); img.src = f.thumb; t.appendChild(img);
      const row = document.createElement('div'); row.className = 'ft';
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = f.short; row.appendChild(nm);
      if (f.auto) { const a = document.createElement('span'); a.className = 'auto'; a.textContent = 'auto'; row.appendChild(a); }
      if (n > 1) {
        const x = document.createElement('button'); x.textContent = '×'; x.title = 'Remove frame';
        x.addEventListener('click', (e) => { e.stopPropagation(); state.frames.splice(i, 1); selectFrame(state.cur >= i && state.cur > 0 ? state.cur - 1 : state.cur, true); refit(); });
        row.appendChild(x);
      }
      t.appendChild(row);
      t.title = f.label + (n > 1 ? ' (click to preview this shot)' : '');
      t.addEventListener('click', () => { if (i !== state.cur) selectFrame(i); });
      tiles.appendChild(t);
    });
    $('frameAdd').disabled = n >= MAX_FRAMES;
    show($('frameClear'), n > 1); show($('frameHint'), n === 1);
    show($('shotLabel'), n > 1);
    if (n > 1) $('shotLabel').textContent = 'Previewing shot ' + (state.cur + 1) + ' of ' + n + ' · one LUT for all';
  }
  $('frameClear').addEventListener('click', () => { state.frames = state.frames.slice(0, 1); selectFrame(0, true); refit(); });
  $('frameAdd').addEventListener('click', () => show($('frameMenu'), $('frameMenu').classList.contains('hidden')));
  $('addThisFrame').addEventListener('click', () => {
    show($('frameMenu'), false);
    busy($('frameAdd'), 'Grabbing…', async () => {
      const r = await host.grabFrame();
      if (!r.ok) { msg(r.error, 'err'); return false; }
      msg(''); await setFrame(r.bytes, 'Frame from “' + r.clip + '”', 'add'); return true;
    });
  });
  $('addAutoFrames').addEventListener('click', () => {
    show($('frameMenu'), false);
    busy($('frameAdd'), 'Picking…', async () => {
      msg('Exporting frames to choose from…');
      const r = await host.pickFrames({ count: 10 });
      if (!r.ok) { msg(r.error, 'err'); return false; }
      const small = r.frames.map((f) => { try { return codec.downscale(codec.decode(f.bytes), 256); } catch (_) { return null; } });
      const pick = GL.pickFrames(small, Math.min(6, MAX_FRAMES - state.frames.length), state.frames.map((f) => f.img));
      for (const i of pick.picked) await setFrame(r.frames[i].bytes, r.frames[i].clip + ' · ' + r.frames[i].tc, state.frames.length ? 'add' : 'replace', true, r.frames[i].tc);
      msg(pickMessage(pick), pick.picked.length ? 'ok' : 'err');
      return pick.picked.length > 0;
    });
  });
  $('grabBtn').addEventListener('click', () => busy($('grabBtn'), 'Grabbing…', async () => {
    const r = await host.grabFrame();
    if (!r.ok) { msg(r.error, 'err'); return false; }
    msg('');
    await setFrame(r.bytes, 'Frame from “' + r.clip + '”', 'replace');
    return true;
  }));
  $('frameBtn').addEventListener('click', async () => {
    const r = await host.pickImage();
    if (!r.ok) { if (!r.canceled) msg(r.error, 'err'); return; }
    await setFrame(r.bytes, r.name, 'replace');
  });

  // ------------------------------------------------------------ matching
  function refit() {
    const refs = activeRefs();
    if (!refs.length || !state.frames.length) {
      state.model = null; state.lut = null; state.views.after = null; show($('quality'), false);
      draw(); updateButtons(); return;
    }
    try {
      state.model = GL.fit(state.frames.map((f) => f.img), refs.map((r) => r.img), { weights: refs.map((r) => r.weight), profile: sel.value, exposure: state.settings.exposure });
      rebuild();
    } catch (e) { msg('Match failed: ' + e.message, 'err'); }
  }
  let qTimer = null;
  function showQuality() {
    if (!state.model || !state.lut) return;
    const q = GL.lutQuality(state.lut, state.model), s = GL.matchScore(state.model, state.lut), n = state.model.refCount || 1;
    $('qScore').textContent = s ? 'Colours ' + Math.round(Math.max(0, s.closer) * 100) + '% closer to the reference' + (n > 1 ? 's' : '') : '';
    const nf = state.model.frameCount || 1;
    $('qNote').textContent = (nf > 1 ? 'One LUT built from ' + nf + ' frames. ' : '') + (n > 1 ? 'Compared with all your stills combined. ' : '') + (state.settings.scene < 0.5 ? 'With a different scene, a lower number is normal: only the look is copied.' : '');
    const list = $('qList'); while (list.firstChild) list.removeChild(list.firstChild);
    const items = q.warnings.length ? q.warnings.slice() : [{ level: 'ok', text: 'No problems found: smooth, no banding risk, no hue jumps.' }];
    const ag = state.model.agreement, act = activeRefs();
    if (ag && ag.outlier >= 0 && act[ag.outlier]) {
      const idx = state.refs.findIndex((r) => r.thumb === act[ag.outlier].thumb);
      items.unshift({ level: 'warn', text: 'Still ' + (idx + 1) + ' looks different from the others. Check it shares the same look, or set its weight to off.' });
    }
    for (const w of items) { const d = document.createElement('div'); d.className = 'qitem small ' + w.level; d.textContent = '• ' + w.text; list.appendChild(d); }
    show($('quality'), true);
  }
  function rebuild() {
    if (!state.model) return;
    state.lut = GL.bakeLut(state.model, state.settings, 33);
    showFrame();
    clearTimeout(qTimer); qTimer = setTimeout(showQuality, 300);
  }
  /** Previews the current frame with the current LUT. */
  function showFrame() {
    if (!state.lut || !state.frame) { draw(); updateButtons(); return; }
    const small = codec.downscale(state.frame, PREVIEW_MAX);
    const conv = GL.bakeConversionLut(sel.value, state.settings.exposure, 33);
    state.views.before = codec.toDataUrl(GL.applyLutToImage(conv, small), small.width, small.height);
    state.views.after = codec.toDataUrl(GL.applyLutToImage(state.lut, small), small.width, small.height);
    draw(); updateButtons();
  }

  // ------------------------------------------------------------ preview
  function draw() {
    const ref = state.refs[state.refMode === 'multi' ? state.refView : 0];
    if (state.view === 'ref' && ref && !state.views.ref) {
      const r = codec.downscale(ref.img, PREVIEW_MAX); state.views.ref = codec.toDataUrl(r.data, r.width, r.height);
    }
    const holdable = !!state.views.after && state.view !== 'ref';
    show($('holdBtn'), holdable);
    const src = holdable && state.holding ? state.views.before : state.views[state.view];
    show($('preview'), !!src); show($('empty'), !src);
    if (src) $('preview').src = src;
  }
  function hold(on) { if (state.holding === on) return; state.holding = on; $('holdBtn').classList.toggle('on', on); $('holdBtn').textContent = on ? 'Showing before…' : 'Hold to compare'; draw(); }
  $('holdBtn').addEventListener('mousedown', () => hold(true));
  ['mouseup', 'mouseleave'].forEach((ev) => $('holdBtn').addEventListener(ev, () => hold(false)));
  function setView(v) {
    state.view = v;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.getAttribute('data-view') === v));
    draw();
  }
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setView(t.getAttribute('data-view'))));

  // ------------------------------------------------------------ actions
  function updateButtons() { const ready = !!state.lut; $('applyBtn').disabled = !ready; $('exportBtn').disabled = !ready; }
  const cubeText = () => {
    const size = state.lutSize || 33, lut = size === 33 ? state.lut : GL.bakeLut(state.model, state.settings, size);
    return GL.toCube(lut, 'LUTrep - ' + refName() + (size !== 33 ? ' ' + size : ''));
  };

  $('applyBtn').addEventListener('click', () => busy($('applyBtn'), 'Applying…', async () => {
    if (!state.lut) return false;
    const r = await host.applyLut(cubeText(), refName(), { autoApply: $('autoApply').checked });
    if (!r.ok) { msg(r.error, 'err'); return false; }
    if (r.applied > 0) { msg(`Added to ${r.applied} clip${r.applied > 1 ? 's' : ''} as a Lumetri Color effect. LUT saved to ${r.file}`, 'ok'); return true; }
    msg('LUT saved (path copied to clipboard): ' + r.file +
      ' — In Lumetri Color → Creative → Look, choose Browse… and paste the path. After restarting Premiere it also appears in the Look list.' +
      (r.note ? ' (' + r.note + ')' : ''), 'ok');
    return true;
  }));
  $('exportBtn').addEventListener('click', () => busy($('exportBtn'), 'Saving…', async () => {
    if (!state.lut) return false;
    const r = await host.saveCube(cubeText(), 'LUTrep_' + refName());
    if (r.ok) msg('Saved ' + r.file, 'ok'); else if (!r.canceled) msg(r.error, 'err');
    return r.ok;
  }));

  // ------------------------------------------------------------ status
  async function poll() {
    const s = await host.status(); const c = $('status');
    c.className = 'chip ' + (s.ok ? 'ok' : 'err');
    c.textContent = s.ok ? '● ' + s.clip : s.error;
  }
  poll(); setInterval(poll, 5000);
  state.refMode = store.get('refMode', 'single') === 'multi' ? 'multi' : 'single';
  renderRefs(); updateExposure(); updateButtons(); updateApplyBar();

  // ------------------------------------------------------------ update check (once per session; sends nothing about you)
  (async () => {
    try {
      const r = await fetch('https://api.github.com/repos/luhcurry/LUTrep/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) return;
      const latest = String((await r.json()).tag_name || '').replace(/^v/, '');
      const current = String(require('uxp').versions.plugin || '');
      const a = latest.split('.').map(Number), b = current.split('.').map(Number);
      let newer = false;
      for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) { newer = (a[i] || 0) > (b[i] || 0); break; }
      if (!latest || !current || !newer) return;
      const bar = $('updateBar');
      bar.textContent = 'LUTrep ' + latest + ' is available (you have ' + current + '). Click to download.';
      bar.classList.remove('hidden');
      bar.addEventListener('click', () => require('uxp').shell.openExternal('https://luhcurry.github.io/LUTrep/download.html', 'Download the latest LUTrep'));
    } catch (_) { /* offline or blocked: no alert */ }
  })();
})();
