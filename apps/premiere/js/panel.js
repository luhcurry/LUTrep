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
    refKind: 'image', look: null, swatch: -1, // 1.6: match to an image, or to a look (a colour palette)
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
  sel.addEventListener('change', () => { state.profileTouched = true; updateExposure(); refit(); });
  /** 1.6 automatic camera profile: set from the clip's metadata unless you picked one yourself. Returns a note. */
  function autoProfile(metas, img) {
    const label = (k) => (GL.listProfiles().find((p) => p.key === k) || { label: k }).label;
    const g = [].concat(metas || []).map((m) => GL.guessProfile(m)).find(Boolean);
    if (g && g.key !== sel.value) {
      if (state.profileTouched) return g.confidence === 'sure' ? 'The clip’s metadata says ' + label(g.key) + '. Change Camera / log profile if that is right.' : '';
      sel.value = g.key; updateExposure(); refit();
      return 'Camera profile set to ' + label(g.key) + ' from the clip’s metadata' + (g.confidence === 'likely' ? ' — check it is right.' : '.');
    }
    if (!g && sel.value === 'rec709' && img && GL.looksLog(img)) return 'This frame looks like log footage (flat and grey). Pick your camera under Camera / log profile for a correct match.';
    return '';
  }
  const noteKind = (n) => (/looks like log|says/.test(n) ? 'err' : 'ok');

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
  const refName = () => { if (state.refKind === 'look' && state.look) return slug(state.look.name); const r = state.refs[0]; if (!r) return 'reference'; return state.refMode === 'multi' && state.refs.length > 1 ? r.name + '_+' + (state.refs.length - 1) : r.name; };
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

  // ------------------------------------------------------------ looks (1.6): templates and palettes
  const TEMPLATES = GL.listTemplates();
  const LOOK_KEYS = Object.keys(GL.TEMPLATE_BASE).concat(['saturation', 'skin']);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const myLooks = () => { try { const v = JSON.parse(store.get('myLooks', '[]')); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
  const saveMyLooks = (v) => store.set('myLooks', JSON.stringify(v));
  const slug = (t) => String(t || 'look').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'look';
  function applyLookSettings(st) { // the sliders a look uses, applied straight away
    for (const k of LOOK_KEYS) {
      const v = st && st[k] != null ? st[k] : GL.DEFAULTS[k];
      state.settings[k] = v; state.draft[k] = v;
      const d = defs.find((x) => x.def.key === k); if (d) { d.input.value = v; d.update(); }
    }
    updateApplyBar();
  }
  function setRefKind(kind) {
    const was = state.refKind; state.refKind = kind === 'look' ? 'look' : 'image'; store.set('refKind', state.refKind);
    $('kindImage').classList.toggle('active', state.refKind === 'image'); $('kindLook').classList.toggle('active', state.refKind === 'look');
    show($('imageBox'), state.refKind === 'image'); show($('lookBox'), state.refKind === 'look');
    if (was !== state.refKind) { applyLookSettings(state.refKind === 'look' && state.look ? state.look.settings : null); state.views.ref = null; renderLooks(); refit(); }
  }
  $('kindImage').addEventListener('click', () => setRefKind('image'));
  $('kindLook').addEventListener('click', () => setRefKind('look'));
  function pickLook(look) { state.look = clone(look); state.swatch = -1; applyLookSettings(state.look.settings); state.views.ref = null; renderLooks(); refit(); }
  const share = (c) => c.share || GL.ROLE_SHARE[c.role] || 0.1;
  function paletteImage(pal, w, h) {
    const d = new Uint8ClampedArray(w * h * 4), tot = pal.reduce((t, c) => t + share(c), 0); let x0 = 0;
    pal.forEach((c, i) => {
      const x1 = i === pal.length - 1 ? w : Math.round(x0 + w * share(c) / tot), v = parseInt(c.hex.slice(1), 16);
      for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) { const k = (y * w + x) * 4; d[k] = (v >> 16) & 255; d[k + 1] = (v >> 8) & 255; d[k + 2] = v & 255; d[k + 3] = 255; }
      x0 = x1;
    });
    return { width: w, height: h, data: d, channels: 4 };
  }
  function renderLooks() {
    const grid = $('lookGrid'); while (grid.firstChild) grid.removeChild(grid.firstChild);
    const add = (look, custom) => {
      const t = document.createElement('div'); t.className = 'looktile' + (state.look && state.look.key === look.key ? ' active' : '');
      t.setAttribute('data-key', look.key); t.title = (look.blurb ? look.blurb + '. ' : '') + 'Click to use this look.';
      const img = document.createElement('img'); img.className = 'ltprev'; t.appendChild(img);
      const strip = document.createElement('img'); strip.className = 'ltstrip'; const pi = paletteImage(look.palette, 96, 8); strip.src = codec.toDataUrl(pi.data, pi.width, pi.height); t.appendChild(strip);
      const nm = document.createElement('div'); nm.className = 'ltname'; nm.textContent = look.name; t.appendChild(nm);
      if (custom) {
        const x = document.createElement('button'); x.className = 'ltx'; x.textContent = '×'; x.title = 'Delete';
        x.addEventListener('click', (e) => { e.stopPropagation(); saveMyLooks(myLooks().filter((m) => m.key !== look.key)); renderLooks(); msg('Deleted “' + look.name + '”.', 'ok'); });
        t.appendChild(x);
      }
      t.addEventListener('click', () => pickLook(look));
      grid.appendChild(t);
    };
    if (state.look && state.look.key === 'custom') add(state.look, false);
    myLooks().forEach((m) => add(m, true));
    TEMPLATES.forEach((t) => add(t, false));
    renderPalette(); lookPreviews();
  }
  let previewRun = 0;
  function lookPreviews() { // small previews of each look on your own frame, a few at a time
    const run = ++previewRun, f = state.frames[state.cur];
    const tiles = Array.from(document.querySelectorAll('#lookGrid .looktile'));
    tiles.forEach((t) => show(t.querySelector('.ltprev'), false));
    if (!f || state.refKind !== 'look') return;
    const small = codec.downscale(f.img, 112);
    const looks = (state.look && state.look.key === 'custom' ? [state.look] : []).concat(myLooks(), TEMPLATES);
    let i = 0;
    const next = () => {
      if (run !== previewRun || i >= tiles.length) return;
      const t = tiles[i++], look = looks.find((l) => l.key === t.getAttribute('data-key'));
      if (look) {
        try {
          const m = GL.fit(small, null, { palette: look.palette, profile: sel.value, exposure: state.settings.exposure });
          const out = GL.applyLutToImage(GL.bakeLut(m, Object.assign({}, GL.DEFAULTS, look.settings || {}), 17), small);
          const im = t.querySelector('.ltprev'); im.src = codec.toDataUrl(out, small.width, small.height); show(im, true);
        } catch (_) {}
      }
      setTimeout(next, 0);
    };
    next();
  }
  function renderPalette() {
    const L = state.look; show($('paletteBox'), !!L); if (!L) return;
    $('paletteName').textContent = L.name;
    const sw = $('swatches'); while (sw.firstChild) sw.removeChild(sw.firstChild);
    L.palette.forEach((c, i) => {
      const b = document.createElement('div'); b.className = 'sw' + (c.role === 'accent' ? ' acc' : '') + (i === state.swatch ? ' active' : '');
      b.style.backgroundColor = c.hex; b.title = c.hex + ' · ' + c.role;
      b.addEventListener('click', () => { state.swatch = state.swatch === i ? -1 : i; renderPalette(); });
      sw.appendChild(b);
    });
    if (L.palette.length < 8) {
      const a = document.createElement('div'); a.className = 'sw add'; a.textContent = '+'; a.title = 'Add a colour';
      a.addEventListener('click', () => { const mid = L.palette[Math.floor(L.palette.length / 2)]; L.palette.push({ hex: mid.hex, role: 'accent', share: GL.ROLE_SHARE.accent }); state.swatch = L.palette.length - 1; editedLook(); });
      sw.appendChild(a);
    }
    const c = L.palette[state.swatch]; show($('swatchEdit'), !!c);
    if (c) { $('swHex').value = c.hex; $('roleDom').classList.toggle('active', c.role === 'dominant'); $('roleAcc').classList.toggle('active', c.role === 'accent'); show($('swRemove'), L.palette.length > 2); }
  }
  let lookTimer = null;
  function editedLook() {
    const L = state.look;
    if (L.key !== 'custom') { L.key = 'custom'; L.name = L.name.replace(/ \(edited\)$/, '') + ' (edited)'; }
    state.views.ref = null; renderLooks();
    clearTimeout(lookTimer); lookTimer = setTimeout(refit, 150);
  }
  $('swHex').addEventListener('change', () => {
    const c = state.look && state.look.palette[state.swatch]; if (!c) return;
    let v = $('swHex').value.trim(); if (v.charAt(0) !== '#') v = '#' + v;
    if (/^#[0-9a-f]{6}$/i.test(v)) { c.hex = v.toUpperCase(); editedLook(); } else { $('swHex').value = c.hex; msg('Use a 6-digit hex code, like #1F4B55.', 'err'); }
  });
  const setRole = (role) => { const c = state.look && state.look.palette[state.swatch]; if (!c || c.role === role) return; c.role = role; c.share = role === 'dominant' ? Math.max(c.share || 0, GL.ROLE_SHARE.dominant * 0.8) : Math.min(c.share || 1, GL.ROLE_SHARE.accent * 0.8); editedLook(); };
  $('roleDom').addEventListener('click', () => setRole('dominant'));
  $('roleAcc').addEventListener('click', () => setRole('accent'));
  $('swRemove').addEventListener('click', () => { const L = state.look; if (!L || L.palette.length <= 2) return; L.palette.splice(state.swatch, 1); state.swatch = -1; editedLook(); });
  $('paletteBtn').addEventListener('click', async () => {
    const r = await host.pickImage(); if (!r.ok) { if (!r.canceled) msg(r.error, 'err'); return; }
    try {
      const pal = GL.extractPalette(load(r.bytes), { k: 6 });
      state.look = { key: 'custom', name: 'From ' + (r.name || 'image').replace(/\.[^.]+$/, ''), palette: pal, settings: {} };
      state.swatch = -1; applyLookSettings({}); state.views.ref = null; renderLooks(); refit(); msg('Palette taken from ' + (r.name || 'the image') + '.', 'ok');
    } catch (e) { msg('Could not read that image: ' + e.message, 'err'); }
  });
  $('lookSave').addEventListener('click', () => { const on = $('lookSaveRow').classList.contains('hidden'); show($('lookSaveRow'), on); if (on && state.look) $('lookName').value = state.look.name.replace(/ \(edited\)$/, ''); });
  $('lookSaveOk').addEventListener('click', () => {
    const name = $('lookName').value.trim(); if (!name || !state.look) return;
    const look = { key: 'my-' + Date.now().toString(36), name, palette: clone(state.look.palette), settings: Object.assign({}, state.look.settings) };
    saveMyLooks([look].concat(myLooks()).slice(0, 24)); state.look = clone(look); show($('lookSaveRow'), false); renderLooks();
    msg('Saved “' + name + '” to your looks.', 'ok');
  });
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
  // ---- 1.6: per-shot balance: frames from different selected clips are evened out before the shared look
  const shotGroups = () => {
    const g = new Map();
    for (const f of state.frames) if (f.shot && f.shot.key) { if (!g.has(f.shot.key)) g.set(f.shot.key, { key: f.shot.key, clip: f.shot.clip, frames: [] }); g.get(f.shot.key).frames.push(f); }
    return Array.from(g.values());
  };
  const canBalance = () => !!host.applyShots && shotGroups().length > 1;
  const balanceOn = () => canBalance() && state.balance;
  function updateBalance() {
    for (const f of state.frames) { f.cdl = null; f.fitImg = f.img; }
    state.shotBal = null;
    if (!balanceOn()) return;
    const groups = shotGroups();
    const r = GL.balanceShots(groups.map((g) => g.frames.map((f) => f.img)), { profile: sel.value, exposure: state.settings.exposure });
    state.shotBal = groups.map((g, i) => Object.assign({}, g, { bal: r.shots[i] }));
    state.shotBal.forEach((g) => g.frames.forEach((f) => { f.cdl = g.bal.cdl; f.fitImg = GL.applyCdlToImage(g.bal.cdl, f.img); }));
  }
  const balanceText = (b) => {
    if (!b) return '';
    const parts = [];
    if (Math.abs(b.stops) >= 0.1) parts.push((b.stops > 0 ? '+' : '') + b.stops.toFixed(1) + ' st');
    if (Math.abs(b.warmth) >= 0.08) parts.push(b.warmth > 0 ? 'warmer' : 'cooler');
    if (Math.abs(b.tint) >= 0.08) parts.push(b.tint > 0 ? 'greener' : 'more magenta');
    return parts.length ? parts.join(', ') : 'no change';
  };
  async function setFrame(bytes, label, how, auto, short, shot) {
    try {
      const img = load(bytes), t = codec.downscale(img, 160);
      const f = { img, thumb: codec.toDataUrl(t.data, t.width, t.height), label, short: short || shortName(label), auto: !!auto, shot: shot || null };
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
    if (state.refKind === 'look') lookPreviews();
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
      if (f.cdl) { const g = (state.shotBal || []).find((x) => x.frames.includes(f)); const b = document.createElement('div'); b.className = 'bal'; b.textContent = balanceText(g && g.bal); b.title = 'How this clip is evened out before the look'; t.appendChild(b); }
      t.title = f.label + (n > 1 ? ' (click to preview this shot)' : '');
      t.addEventListener('click', () => { if (i !== state.cur) selectFrame(i); });
      tiles.appendChild(t);
    });
    $('frameAdd').disabled = n >= MAX_FRAMES;
    show($('frameClear'), n > 1); show($('frameHint'), n === 1);
    show($('balanceRow'), canBalance()); $('balanceBox').checked = !!state.balance;
    if (canBalance()) $('balanceNote').textContent = state.balance ? shotGroups().length + ' clips, each with its own LUT' : 'exposure and white balance, per clip';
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
      msg(''); await setFrame(r.bytes, 'Frame from “' + r.clip + '”', 'add');
      const n = autoProfile([r.meta], state.frame); if (n) msg(n, noteKind(n)); return true;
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
      for (const i of pick.picked) await setFrame(r.frames[i].bytes, r.frames[i].clip + ' · ' + r.frames[i].tc, state.frames.length ? 'add' : 'replace', true, r.frames[i].key ? shortName(r.frames[i].clip) : r.frames[i].tc, r.frames[i].key ? { key: r.frames[i].key, clip: r.frames[i].clip } : null);
      const n = pick.picked.length ? autoProfile(pick.picked.map((i) => r.frames[i].meta), state.frame) : '';
      msg(pickMessage(pick) + (n ? ' ' + n : ''), pick.picked.length && noteKind(n) === 'ok' ? 'ok' : 'err');
      return pick.picked.length > 0;
    });
  });
  $('grabBtn').addEventListener('click', () => busy($('grabBtn'), 'Grabbing…', async () => {
    const r = await host.grabFrame();
    if (!r.ok) { msg(r.error, 'err'); return false; }
    msg('');
    await setFrame(r.bytes, 'Frame from “' + r.clip + '”', 'replace');
    const n = autoProfile([r.meta], state.frame); if (n) msg(n, noteKind(n));
    return true;
  }));
  $('frameBtn').addEventListener('click', async () => {
    const r = await host.pickImage();
    if (!r.ok) { if (!r.canceled) msg(r.error, 'err'); return; }
    await setFrame(r.bytes, r.name, 'replace');
  });

  // ------------------------------------------------------------ matching
  function refit() {
    const refs = activeRefs(), lookMode = state.refKind === 'look';
    if ((lookMode ? !state.look : !refs.length) || !state.frames.length) {
      state.model = null; state.lut = null; state.views.after = null; show($('quality'), false);
      draw(); updateButtons(); return;
    }
    try {
      updateBalance();
      if (canBalance()) renderFrames();
      state.model = GL.fit(state.frames.map((f) => f.fitImg || f.img), lookMode ? null : refs.map((r) => r.img), { weights: lookMode ? null : refs.map((r) => r.weight), palette: lookMode ? state.look.palette : null, profile: sel.value, exposure: state.settings.exposure });
      rebuild();
    } catch (e) { msg('Match failed: ' + e.message, 'err'); }
  }
  let qTimer = null;
  function showQuality() {
    if (!state.model || !state.lut) return;
    const q = GL.lutQuality(state.lut, state.model), s = GL.matchScore(state.model, state.lut), n = state.model.refCount || 1;
    const lk = state.refKind === 'look';
    $('qScore').textContent = s ? 'Colours ' + Math.round(Math.max(0, s.closer) * 100) + '% closer to ' + (lk ? 'the look' : 'the reference' + (n > 1 ? 's' : '')) : '';
    const nf = state.model.frameCount || 1;
    $('qNote').textContent = (nf > 1 ? 'One LUT built from ' + nf + ' frames. ' : '') + (n > 1 && !lk ? 'Compared with all your stills combined. ' : '') + (lk ? 'Shows how far the colours moved towards the palette.' : state.settings.scene < 0.5 ? 'With a different scene, a lower number is normal: only the look is copied.' : '');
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
    const cur = state.frames[state.cur];
    const balanced = cur && cur.cdl ? GL.applyCdlToImage(cur.cdl, small) : small;
    state.views.after = codec.toDataUrl(GL.applyLutToImage(state.lut, balanced), small.width, small.height);
    draw(); updateButtons();
  }

  // ------------------------------------------------------------ preview
  function draw() {
    const ref = state.refKind === 'look' ? (state.look ? { img: paletteImage(state.look.palette, 480, 270) } : null) : state.refs[state.refMode === 'multi' ? state.refView : 0];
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
    if (balanceOn() && state.shotBal) {
      const name = 'LUTrep - ' + refName(), size = state.lutSize || 33;
      const lut = size === 33 ? state.lut : GL.bakeLut(state.model, state.settings, size);
      const shots = state.shotBal.map((g, i) => ({ key: g.key, cube: GL.toCube(GL.composeCdlLut(g.bal.cdl, lut), name + ' shot ' + (i + 1)) }));
      const r = await host.applyShots(shots, GL.toCube(lut, name), refName());
      if (!r.ok) { msg(r.error, 'err'); return false; }
      msg('Added to ' + r.applied + (r.applied === 1 ? ' clip' : ' clips') + ' as Lumetri Color, each evened out first.' + (r.plain ? ' ' + r.plain + ' had no frame, so they got the look without balancing.' : ''), 'ok');
      return r.applied > 0;
    }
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
  setRefKind(store.get('refKind', 'image')); renderLooks();
  state.balance = store.get('balance', '1') === '1';
  $('balanceBox').addEventListener('change', () => { state.balance = $('balanceBox').checked; store.set('balance', state.balance ? '1' : '0'); refit(); renderFrames(); });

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
