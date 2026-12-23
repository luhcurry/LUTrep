/* LUTrep panel UI (runs sandboxed; talks to Resolve through window.lutrepHost when present). */
(function () {
  'use strict';
  const CC = window.LUTrep;
  const host = window.lutrepHost || null;
  const $ = (id) => document.getElementById(id);

  const ALL = CC.SLIDERS.main.concat(CC.SLIDERS.advanced).map((d) => Object.assign({ fmt: (v) => CC.formatSlider(d, v) }, d));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('lutrep.' + k); return v == null ? d : v; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('lutrep.' + k, v); } catch (_) {} },
  };

  const state = {
    settings: Object.assign({}, CC.DEFAULTS, { exposure: 0 }), // what the preview and exports use
    draft: null, undo: null, holding: false, // draft: slider values not applied yet; undo: settings before the last Apply
    refs: [], refMode: 'single', refView: 0, // refs: [{img, url, name, weight}]
    refKind: 'image', look: null, swatch: -1, // 1.6: match to an image, or to a look (a colour palette)
    frame: null, model: null, lut: null, lutSize: 33,
    frames: [], cur: 0, // footage frames from one or more shots: [{img, url, name, label, auto, masks}]; cur = the one previewed
    people: false, // skin and people detection on
    before: null, after: null, view: 'split', split: 0.5,
    display: 'rec709', frameBlob: null, frameName: 'photo',
    raw: null, // {camera, width, height, autoEv} when the photo is a camera RAW file
  };
  state.draft = Object.assign({}, state.settings);
  const inputProfile = () => (state.raw ? 'raw' : sel.value);

  // ------------------------------------------------------------ setup
  const sel = $('profile');
  for (const p of CC.listProfiles()) { const o = document.createElement('option'); o.value = p.key; o.textContent = p.label; sel.appendChild(o); }
  sel.addEventListener('change', () => { state.profileTouched = true; if (sel.value === 'rec709' && !state.raw) setSlider('exposure', 0); updateExposureSlider(); refit(); });
  /**
   * 1.6 automatic camera profile (panels): sets the profile from the clip's metadata, unless you picked one yourself.
   * Returns a note for the message line ('' when there is nothing to say).
   */
  function autoProfile(metas, img) {
    const label = (k) => (CC.listProfiles().find((p) => p.key === k) || { label: k }).label;
    const g = [].concat(metas || []).map((m) => CC.guessProfile(m)).find(Boolean);
    if (g && g.key !== sel.value) {
      if (state.profileTouched) return g.confidence === 'sure' ? 'The clip’s metadata says ' + label(g.key) + '. Change Camera / log profile if that is right.' : '';
      sel.value = g.key; if (g.key === 'rec709') setSlider('exposure', 0); updateExposureSlider(); refit();
      return 'Camera profile set to ' + label(g.key) + ' from the clip’s metadata' + (g.confidence === 'likely' ? ' — check it is right.' : '.');
    }
    if (!g && sel.value === 'rec709' && img && CC.looksLog(img)) return 'This frame looks like log footage (flat and grey). Pick your camera under Camera / log profile for a correct match.';
    return '';
  }

  function makeSlider(def, parent) {
    const wrap = document.createElement('div'); wrap.className = 'slider';
    const id = 's_' + def.key;
    wrap.innerHTML = `<label for="${id}"></label><output></output><input id="${id}" type="range">` + (def.ends ? '<div class="ends"><span></span><span></span></div>' : '');
    wrap.querySelector('label').textContent = def.label;
    if (def.tip) wrap.title = def.tip;
    const input = wrap.querySelector('input'), out = wrap.querySelector('output');
    Object.assign(input, { min: def.min, max: def.max, step: def.step, value: state.settings[def.key] });
    if (def.ends) { const s = wrap.querySelectorAll('.ends span'); s[0].textContent = def.ends[0]; s[1].textContent = def.ends[1]; }
    const show = () => {
      out.textContent = def.fmt(+input.value);
      input.style.setProperty('--p', ((+input.value - def.min) / (def.max - def.min) * 100) + '%');
      wrap.classList.toggle('changed', +input.value !== state.settings[def.key]);
    };
    input.addEventListener('input', () => { state.draft[def.key] = +input.value; show(); updateApplyBar(); });
    input.addEventListener('pointerdown', () => document.body.classList.add('dragging'));
    input.addEventListener('pointerup', () => document.body.classList.remove('dragging'));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyChanges(); });
    def.input = input; def.show = show; show();
    parent.appendChild(wrap);
  }
  // sliders, in folding groups (open/closed state remembered)
  for (const grp of CC.SLIDER_GROUPS) {
    const det = document.createElement('details');
    det.className = 'group'; det.dataset.group = grp.key;
    det.innerHTML = '<summary></summary>';
    det.querySelector('summary').textContent = grp.label;
    for (const k of grp.keys) makeSlider(ALL.find((d) => d.key === k), det);
    $('groups').appendChild(det);
  }
  // people detection (skin + subject): web and Resolve, where js/people.js is loaded
  const PEOPLE = window.LUTrepPeople || null;
  if (PEOPLE) {
    const det = document.querySelector('details.group[data-group="colour"]');
    const row = document.createElement('label'); row.className = 'check'; row.id = 'peopleRow';
    row.innerHTML = '<input type="checkbox" id="detectPeople"><span><strong>Detect people</strong><small id="peopleNote"></small></span>';
    const fd = ALL.find((x) => x.key === 'focus');
    det.insertBefore(row, fd && fd.input ? fd.input.parentElement : null); // the switch, then Focus on people under it
    $('peopleNote').textContent = host ? 'Finds skin and people, so skin protection only affects real skin and the match can focus on people. Runs on this computer.' : PEOPLE.note;
  }
  document.querySelectorAll('details.group').forEach((det) => {
    det.open = store.get('group.' + det.dataset.group, det.dataset.group === 'output' ? '0' : '1') === '1';
    det.addEventListener('toggle', () => store.set('group.' + det.dataset.group, det.open ? '1' : '0'));
  });
  const engSel = $('engine');
  engSel.value = store.get('engine', 'new') === 'classic' ? 'classic' : 'new';
  state.settings.engine = engSel.value;
  engSel.addEventListener('change', () => { state.settings.engine = engSel.value; state.draft.engine = engSel.value; store.set('engine', engSel.value); rebuild(); });
  const sizeSel = $('lutSize');
  sizeSel.value = store.get('lutSize', '33') === '65' ? '65' : '33';
  state.lutSize = +sizeSel.value;
  sizeSel.addEventListener('change', () => { state.lutSize = +sizeSel.value; store.set('lutSize', sizeSel.value); });
  $('resetBtn').addEventListener('click', () => { // a reset is a change like any other: Apply makes it live
    Object.assign(state.draft, CC.DEFAULTS, { exposure: state.raw ? state.raw.autoEv : 0, engine: state.settings.engine });
    syncSliders(); updateApplyBar();
  });
  function syncSliders() { ALL.forEach((d) => { if (d.input) { d.input.value = state.draft[d.key]; d.show(); } }); }
  function setSlider(key, value) { // set by LUTrep itself (e.g. RAW auto-exposure): applies straight away
    const d = ALL.find((x) => x.key === key);
    state.settings[key] = value; state.draft[key] = value;
    if (d && d.input) { d.input.value = value; d.show(); }
    updateApplyBar();
  }
  // ------------------------------------------------------------ Apply / Undo
  const SLIDER_KEYS = ALL.map((d) => d.key);
  const pendingKeys = () => SLIDER_KEYS.filter((k) => state.draft[k] !== state.settings[k]);
  function updateApplyBar() {
    const n = pendingKeys().length, bar = $('applyBar');
    bar.classList.toggle('pending', n > 0);
    $('abTitle').textContent = n ? n + (n === 1 ? ' change' : ' changes') + ' not applied' : 'Preview up to date';
    $('abNote').textContent = n ? 'The preview holds until you apply' : (state.undo ? 'Undo goes back to your previous settings' : 'Move a slider, then Apply');
    $('applyChanges').disabled = n === 0;
    $('undoBtn').disabled = !state.undo;
  }
  function commit(next) {
    const needsRefit = ALL.some((d) => d.refit && next[d.key] !== state.settings[d.key]);
    Object.assign(state.settings, next);
    state.draft = Object.assign({}, state.settings);
    syncSliders(); updateApplyBar();
    needsRefit ? refit() : rebuild();
  }
  function applyChanges() {
    if (!pendingKeys().length) return;
    state.undo = Object.assign({}, state.settings);
    commit(state.draft);
    pulse($('applyChanges'));
  }
  $('applyChanges').addEventListener('click', applyChanges);
  $('undoBtn').addEventListener('click', () => {
    if (!state.undo) return;
    const back = state.undo; state.undo = null;
    commit(back);
    toast('Back to your previous settings.', 'ok');
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); applyChanges(); } });
  function updatePeopleUI() {
    const d = ALL.find((x) => x.key === 'focus');
    if (d && d.input) d.input.parentElement.hidden = !state.people;
    const cb = $('detectPeople'); if (cb) cb.checked = state.people;
  }
  if (PEOPLE) {
    $('detectPeople').addEventListener('change', (e) => {
      state.people = e.target.checked; store.set('people', state.people ? '1' : '0');
      updatePeopleUI(); refit();
    });
  }
  /** Finds skin and people in every picture that hasn't been looked at yet, then matches again. */
  let maskRun = null;
  function ensureMasks() {
    if (!state.people || !PEOPLE || maskRun) return;
    const todo = state.frames.concat(state.refs).filter((x) => x.masks === undefined);
    if (!todo.length) return;
    maskRun = (async () => {
      msg(PEOPLE.ready ? 'Finding people…' : 'Loading people detection (first time only)…');
      try {
        for (const x of todo) x.masks = await PEOPLE.masks(x.img);
        msg('');
      } catch (e) {
        for (const x of todo) if (x.masks === undefined) x.masks = null;
        state.people = false; store.set('people', '0'); updatePeopleUI();
        msg('People detection could not start (' + (e && e.message ? e.message : e) + '). Skin protection uses colour instead.', 'err');
      } finally { maskRun = null; }
      refit();
    })();
  }
  function updateExposureSlider() {
    const d = ALL.find((x) => x.key === 'exposure');
    if (!d || !d.input) return;
    const wrap = d.input.parentElement;
    wrap.hidden = state.raw ? false : (state.display === 'srgb' || inputProfile() === 'rec709'); // only for log video and RAW photos
    wrap.querySelector('label').textContent = state.raw ? 'Exposure (RAW)' : d.label;
  }

  let timer = null;
  function schedule(fn) { clearTimeout(timer); timer = setTimeout(fn, 40); }

  // ------------------------------------------------------------ images
  // Bigger previews on wide screens, where the preview fills most of the window.
  const previewSize = () => (window.matchMedia && window.matchMedia('(min-width: 1100px)').matches ? 1280 : 640);

  async function decode(blob, maxSide) {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h);
    return { width: w, height: h, data: d.data, channels: 4 };
  }

  // ------------------------------------------------------------ references (Single or Multi)
  const MAX_REFS = 6, WEIGHTS = [1, 2, 0.5];
  const activeRefs = () => (state.refMode === 'multi' ? state.refs.filter((r) => r.weight > 0) : state.refs.slice(0, 1).map((r) => Object.assign({}, r, { weight: 1 })));
  const refName = () => { if (state.refKind === 'look' && state.look) return slug(state.look.name); const r = state.refs[0]; if (!r) return 'reference'; return state.refMode === 'multi' && state.refs.length > 1 ? r.name + '_+' + (state.refs.length - 1) : r.name; };
  async function readRef(blob, name) {
    return { img: await decode(blob, previewSize()), url: URL.createObjectURL(blob), name: (name || 'reference').replace(/\.[^.]+$/, ''), weight: 1 };
  }
  async function setReference(blob, name) {
    try {
      const r = await readRef(blob, name);
      if (state.refMode === 'multi') {
        if (state.refs.length >= MAX_REFS) { msg('Up to ' + MAX_REFS + ' stills. Remove one to add another.', 'err'); return; }
        state.refs.push(r); state.refView = state.refs.length - 1;
      } else {
        state.refs.forEach((x, i) => { if (i === 0) URL.revokeObjectURL(x.url); });
        state.refs[0] = r; state.refView = 0;
      }
      msg('');
      renderRefs(); refit();
    } catch (e) { msg('Could not read that image: ' + e.message, 'err'); }
  }
  function renderRefs() {
    const multi = state.refMode === 'multi';
    document.querySelectorAll('#refModeSeg button').forEach((b) => { const on = b.dataset.refmode === state.refMode; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
    $('refDrop').hidden = multi; $('refStrip').hidden = !multi; $('refMultiHint').hidden = !multi;
    const first = state.refs[0];
    const t = $('refThumb'); t.hidden = !first; $('refHint').hidden = !!first; if (first) t.src = first.url;
    const tiles = $('refTiles'); tiles.textContent = '';
    state.refs.forEach((r, i) => {
      const tile = document.createElement('div');
      tile.className = 'ref-tile' + (i === state.refView ? ' active' : '') + (r.weight ? '' : ' off');
      tile.tabIndex = 0; tile.title = r.name + ' (click to view)';
      tile.innerHTML = '<img alt=""><div class="row2"><span>Still ' + (i + 1) + '</span><button type="button" class="w"></button></div><button type="button" class="x" aria-label="Remove still">×</button>';
      tile.querySelector('img').src = r.url;
      const w = tile.querySelector('.w');
      w.textContent = r.weight ? r.weight + '×' : 'off'; w.title = 'Weight: how much this still counts. Click to change.';
      w.addEventListener('click', (e) => { e.stopPropagation(); const k = WEIGHTS.indexOf(r.weight); r.weight = k < 0 || k === WEIGHTS.length - 1 ? (r.weight === 0 ? 1 : 0) : WEIGHTS[k + 1]; renderRefs(); refit(); });
      tile.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); URL.revokeObjectURL(r.url); state.refs.splice(i, 1); state.refView = Math.max(0, Math.min(state.refView, state.refs.length - 1)); renderRefs(); refit(); });
      const view = () => { state.refView = i; renderRefs(); setView('ref'); };
      tile.addEventListener('click', view);
      tile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); view(); } });
      tiles.appendChild(tile);
    });
    $('refAdd').hidden = state.refs.length >= MAX_REFS;
  }
  function setRefMode(mode) {
    state.refMode = mode === 'multi' ? 'multi' : 'single';
    store.set('refMode', state.refMode);
    if (state.refMode === 'single') state.refView = 0;
    renderRefs(); refit();
  }
  document.querySelectorAll('#refModeSeg button').forEach((b) => b.addEventListener('click', () => setRefMode(b.dataset.refmode)));

  // ------------------------------------------------------------ looks (1.6): templates and palettes
  const TEMPLATES = CC.listTemplates();
  const LOOK_KEYS = Object.keys(CC.TEMPLATE_BASE).concat(['saturation', 'skin']); // sliders a look may set
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const myLooks = () => { try { const v = JSON.parse(store.get('myLooks', '[]')); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
  const saveMyLooks = (v) => store.set('myLooks', JSON.stringify(v));
  const slug = (t) => String(t || 'look').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'look';
  /** Sets the sliders a look uses (and puts the rest of those back to normal), straight away. */
  function applyLookSettings(settings) { for (const k of LOOK_KEYS) setSlider(k, settings && settings[k] != null ? settings[k] : CC.DEFAULTS[k]); }
  function setRefKind(kind) {
    const was = state.refKind;
    state.refKind = kind === 'look' ? 'look' : 'image';
    store.set('refKind', state.refKind);
    document.querySelectorAll('#refKindSeg button').forEach((b) => { const on = b.dataset.refkind === state.refKind; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
    $('imagePanel').hidden = state.refKind !== 'image'; $('lookPanel').hidden = state.refKind !== 'look';
    if (was !== state.refKind) {
      if (state.refKind === 'image') applyLookSettings(null);
      else if (state.look) applyLookSettings(state.look.settings);
      renderLooks(); refit();
    }
  }
  document.querySelectorAll('#refKindSeg button').forEach((b) => b.addEventListener('click', () => setRefKind(b.dataset.refkind)));
  function pickLook(look) {
    state.look = clone(look); state.swatch = -1;
    applyLookSettings(state.look.settings);
    renderLooks(); refit();
  }
  /** A palette as a picture: one band per colour, as wide as its share. */
  function paletteImage(pal, w, h) {
    const d = new Uint8ClampedArray(w * h * 4), tot = pal.reduce((t, c) => t + (c.share || CC.ROLE_SHARE[c.role] || 0.1), 0);
    let x0 = 0;
    pal.forEach((c, i) => {
      const x1 = i === pal.length - 1 ? w : Math.round(x0 + w * (c.share || CC.ROLE_SHARE[c.role] || 0.1) / tot);
      const v = parseInt(c.hex.slice(1), 16), r = (v >> 16) & 255, g2 = (v >> 8) & 255, b = v & 255;
      for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) { const k = (y * w + x) * 4; d[k] = r; d[k + 1] = g2; d[k + 2] = b; d[k + 3] = 255; }
      x0 = x1;
    });
    return { width: w, height: h, data: d, channels: 4 };
  }
  function stripEl(pal) {
    const s2 = document.createElement('span'); s2.className = 'lt-strip';
    for (const c of pal) { const i = document.createElement('i'); i.style.background = c.hex; i.style.flexGrow = String(c.share || CC.ROLE_SHARE[c.role] || 0.1); s2.appendChild(i); }
    return s2;
  }
  function renderLooks() {
    const grid = $('lookGrid'); grid.textContent = '';
    const mine = myLooks();
    const add = (look, custom) => {
      const b = document.createElement('div');
      const on = !!state.look && state.look.key === look.key;
      b.className = 'look-tile' + (on ? ' active' : ''); b.tabIndex = 0; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(on));
      b.dataset.key = look.key; b.title = (look.blurb ? look.blurb + '. ' : '') + 'Click to use this look.';
      const cv = document.createElement('canvas'); cv.className = 'lt-prev'; cv.width = 112; cv.height = 63; b.appendChild(cv);
      b.appendChild(stripEl(look.palette));
      const nm = document.createElement('span'); nm.className = 'lt-name'; nm.textContent = look.name; b.appendChild(nm);
      if (custom) {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Delete ' + look.name);
        x.addEventListener('click', (e) => { e.stopPropagation(); saveMyLooks(myLooks().filter((m) => m.key !== look.key)); renderLooks(); toast('Deleted “' + look.name + '”', 'ok'); });
        b.appendChild(x);
      }
      const go = () => pickLook(look);
      b.addEventListener('click', go);
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      grid.appendChild(b);
    };
    if (mine.length) { const h = document.createElement('p'); h.className = 'look-group'; h.textContent = 'My looks'; grid.appendChild(h); mine.forEach((m) => add(m, true)); const h2 = document.createElement('p'); h2.className = 'look-group'; h2.textContent = 'Built in'; grid.appendChild(h2); }
    if (state.look && state.look.key === 'custom') add(state.look, false);
    TEMPLATES.forEach((t) => add(t, false));
    renderPalette();
    lookPreviews();
  }
  /** Small previews of each look on your own frame (worked out a few at a time, so the page stays responsive). */
  let previewRun = 0;
  function lookPreviews() {
    const run = ++previewRun, f = state.frames[state.cur];
    const tiles = [...document.querySelectorAll('#lookGrid .look-tile')];
    if (!f || state.refKind !== 'look') { tiles.forEach((t) => { t.classList.add('no-prev'); }); return; }
    const sc = document.createElement('canvas'), W = 112, H = Math.max(36, Math.round(112 * f.img.height / f.img.width));
    sc.width = f.img.width; sc.height = f.img.height; sc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.img.data), f.img.width, f.img.height), 0, 0);
    const tc = document.createElement('canvas'); tc.width = W; tc.height = H; tc.getContext('2d').drawImage(sc, 0, 0, W, H);
    const small = { width: W, height: H, data: tc.getContext('2d').getImageData(0, 0, W, H).data, channels: 4 };
    const looks = (state.look && state.look.key === 'custom' ? [state.look] : []).concat(myLooks(), TEMPLATES);
    const byKey = new Map(looks.map((l) => [l.key, l]));
    let i = 0;
    const next = () => {
      if (run !== previewRun || i >= tiles.length) return;
      const t = tiles[i++], look = byKey.get(t.dataset.key), cv = t.querySelector('canvas');
      if (look && cv) {
        try {
          const m = CC.fit(small, null, { palette: look.palette, profile: inputProfile(), exposure: state.settings.exposure, display: state.display });
          const out = CC.applyLutToImage(CC.bakeLut(m, Object.assign({}, CC.DEFAULTS, look.settings || {}), 17), small);
          cv.width = W; cv.height = H; cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out), W, H), 0, 0);
          t.classList.remove('no-prev');
        } catch (_) { t.classList.add('no-prev'); }
      }
      setTimeout(next, 0);
    };
    next();
  }
  /** The palette of the look in use, as swatches you can edit. */
  function renderPalette() {
    const box = $('paletteBox'), L = state.look;
    box.hidden = !L;
    if (!L) return;
    $('paletteName').textContent = L.name;
    const sw = $('swatches'); sw.textContent = '';
    L.palette.forEach((c, i) => {
      const b = document.createElement('button'); b.type = 'button';
      b.className = 'swatch' + (i === state.swatch ? ' active' : '') + (c.role === 'accent' ? ' accent' : '');
      b.style.background = c.hex; b.title = c.hex + ' · ' + (c.role === 'accent' ? 'accent' : 'dominant');
      b.setAttribute('aria-label', 'Colour ' + (i + 1) + ', ' + c.hex + ', ' + c.role);
      b.addEventListener('click', () => { state.swatch = state.swatch === i ? -1 : i; renderPalette(); });
      sw.appendChild(b);
    });
    if (L.palette.length < 8) {
      const add = document.createElement('button'); add.type = 'button'; add.className = 'swatch add'; add.textContent = '+'; add.title = 'Add a colour'; add.setAttribute('aria-label', 'Add a colour');
      add.addEventListener('click', () => { const mid = L.palette[Math.floor(L.palette.length / 2)]; L.palette.push({ hex: mid.hex, role: 'accent', share: CC.ROLE_SHARE.accent }); state.swatch = L.palette.length - 1; editedLook(); });
      sw.appendChild(add);
    }
    const ed = $('swatchEdit'), c = L.palette[state.swatch];
    ed.hidden = !c;
    if (c) {
      $('swColor').value = c.hex.toLowerCase(); $('swHex').value = c.hex;
      document.querySelectorAll('#swRoleSeg button').forEach((b) => { const on = b.dataset.role === c.role; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
      $('swRemove').hidden = L.palette.length <= 2;
    }
  }
  let lookTimer = null;
  /** The palette changed: it becomes your own (unsaved) look, and the match follows. */
  function editedLook() {
    const L = state.look;
    if (L.key !== 'custom') { L.key = 'custom'; L.name = L.name.replace(/ \(edited\)$/, '') + ' (edited)'; }
    renderLooks();
    clearTimeout(lookTimer); lookTimer = setTimeout(refit, 120);
  }
  const setSwatch = (hex) => { const c = state.look && state.look.palette[state.swatch]; if (!c || !/^#[0-9a-f]{6}$/i.test(hex)) return; c.hex = hex.toUpperCase(); editedLook(); };
  $('swColor').addEventListener('input', (e) => setSwatch(e.target.value));
  $('swHex').addEventListener('change', (e) => { let v = e.target.value.trim(); if (!v.startsWith('#')) v = '#' + v; if (/^#[0-9a-f]{6}$/i.test(v)) setSwatch(v); else { e.target.value = state.look.palette[state.swatch].hex; msg('Use a 6-digit hex code, like #1F4B55.', 'err'); } });
  document.querySelectorAll('#swRoleSeg button').forEach((b) => b.addEventListener('click', () => {
    const c = state.look && state.look.palette[state.swatch]; if (!c || c.role === b.dataset.role) return;
    c.role = b.dataset.role;
    // a dominant colour covers more of the picture, an accent less
    c.share = c.role === 'dominant' ? Math.max(c.share || 0, CC.ROLE_SHARE.dominant * 0.8) : Math.min(c.share || 1, CC.ROLE_SHARE.accent * 0.8);
    editedLook();
  }));
  $('swRemove').addEventListener('click', () => { const L = state.look; if (!L || L.palette.length <= 2) return; L.palette.splice(state.swatch, 1); state.swatch = -1; editedLook(); });
  $('paletteFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const img = await decode(f, 512);
      const pal = CC.extractPalette(img, { k: 6, display: state.display });
      state.look = { key: 'custom', name: 'From ' + f.name.replace(/\.[^.]+$/, ''), palette: pal, settings: {} };
      state.swatch = -1; applyLookSettings({}); renderLooks(); refit();
      toast('Palette taken from ' + f.name, 'ok');
    } catch (err) { msg('Could not read that image: ' + err.message, 'err'); }
  });
  $('lookSave').addEventListener('click', () => { const r = $('lookSaveRow'); r.hidden = !r.hidden; if (!r.hidden) { $('lookName').value = state.look ? state.look.name.replace(/ \(edited\)$/, '') : ''; $('lookName').focus(); } });
  const doSave = () => {
    const name = $('lookName').value.trim(); if (!name || !state.look) { $('lookName').focus(); return; }
    const look = { key: 'my-' + Date.now().toString(36), name, palette: clone(state.look.palette), settings: Object.assign({}, state.look.settings) };
    saveMyLooks([look].concat(myLooks()).slice(0, 24));
    state.look = clone(look); $('lookSaveRow').hidden = true; renderLooks();
    toast('Saved “' + name + '” to My looks', 'ok');
  };
  $('lookSaveOk').addEventListener('click', doSave);
  $('lookName').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSave(); if (e.key === 'Escape') $('lookSaveRow').hidden = true; });
  const MAX_FRAMES = 12;
  /** "Added 4 frames. Skipped 3: too dark, title card." */
  function pickMessage(pick) {
    const n = pick.picked.length, sk = pick.skipped.length;
    const why = sk ? ' Skipped ' + sk + ': ' + Array.from(new Set(pick.skipped.map((x) => x.reason))).join(', ') + '.' : '';
    if (!n) return 'No new frames to add.' + why;
    return 'Added ' + n + (n === 1 ? ' frame.' : ' frames.') + why;
  }
  // ---- 1.6: per-shot balance (panels): frames from different clips are evened out before the shared LUT
  const shotGroups = () => { // frames grouped by the clip they came from (frames with no clip are left out)
    const g = new Map();
    for (const f of state.frames) if (f.shot && f.shot.key) { if (!g.has(f.shot.key)) g.set(f.shot.key, { key: f.shot.key, tc: f.shot.tc, clip: f.shot.clip, frames: [] }); g.get(f.shot.key).frames.push(f); }
    return Array.from(g.values());
  };
  const canBalance = () => !!(host && host.applyShots) && state.display !== 'srgb' && shotGroups().length > 1;
  const balanceOn = () => canBalance() && state.balance;
  function updateBalance() { // works out each clip's correction and the balanced frames used for fitting
    for (const f of state.frames) { f.cdl = null; f.fitImg = f.img; }
    state.shotBal = null;
    if (!balanceOn()) return;
    const groups = shotGroups();
    const r = CC.balanceShots(groups.map((g) => g.frames.map((f) => f.img)), { profile: inputProfile(), exposure: state.settings.exposure });
    state.shotBal = groups.map((g, i) => Object.assign({}, g, { bal: r.shots[i] }));
    state.shotBal.forEach((g) => g.frames.forEach((f) => { f.cdl = g.bal.cdl; f.fitImg = CC.applyCdlToImage(g.bal.cdl, f.img); }));
  }
  const balanceText = (b) => {
    if (!b) return '';
    const parts = [];
    if (Math.abs(b.stops) >= 0.1) parts.push((b.stops > 0 ? '+' : '') + b.stops.toFixed(1) + ' st');
    if (Math.abs(b.warmth) >= 0.08) parts.push(b.warmth > 0 ? 'warmer' : 'cooler');
    if (Math.abs(b.tint) >= 0.08) parts.push(b.tint > 0 ? 'greener' : 'more magenta');
    return parts.length ? parts.join(', ') : 'no change';
  };
  const shortName = (label) => String(label || 'frame').replace(/^Frame from “(.*)”$/, '$1').replace(/\.[^.]+$/, '').slice(0, 18);
  /**
   * Loads a footage frame. how: 'replace' (start again with this frame) or 'add' (one more shot for the same LUT).
   */
  async function setFrame(blob, label, fromFile, how, extra) {
    if (fromFile && window.LUTrepRaw && window.LUTrepRaw.isRawName(label)) return setRawFrame(blob, label);
    if (fromFile && !window.LUTrepRaw && /\.(arw|cr2|cr3|nef|dng|raf|orf|rw2|pef|srw)$/i.test(label || '')) {
      msg('RAW support is still loading. Try again in a moment.', 'err'); return;
    }
    try {
      const entry = Object.assign({ img: await decode(blob, previewSize()), url: URL.createObjectURL(blob), blob: fromFile ? blob : null, label: label || 'frame', name: (label || 'photo').replace(/\.[^.]+$/, ''), short: shortName(label), auto: false }, extra || {});
      if (state.raw) { state.raw = null; setSlider('exposure', 0); updateExposureSlider(); updateFormats(); }
      if (how === 'add' && state.frames.length && state.display !== 'srgb') {
        if (state.frames.length >= MAX_FRAMES) { URL.revokeObjectURL(entry.url); msg('Up to ' + MAX_FRAMES + ' frames. Remove one to add another.', 'err'); return; }
        state.frames.push(entry);
      } else {
        state.frames.forEach((f) => URL.revokeObjectURL(f.url));
        state.frames = [entry];
      }
      selectFrame(state.frames.length - 1, true);
      refit();
    } catch (e) { msg('Could not read the frame: ' + e.message, 'err'); }
  }
  /** Makes frame i the one shown in the preview (the LUT stays the same). */
  function selectFrame(i, quiet) {
    state.cur = Math.max(0, Math.min(i, state.frames.length - 1));
    const f = state.frames[state.cur];
    state.frame = f ? f.img : null;
    state.frameBlob = f ? f.blob : null;
    state.frameName = f ? f.name : 'photo';
    if (f) $('frameInfo').textContent = f.label + ' · ' + f.img.width + '×' + f.img.height + (state.frames.length > 1 ? ' · ' + state.frames.length + ' frames' : '');
    renderFrames();
    if (!quiet) showFrame();
    if (state.refKind === 'look') lookPreviews();
  }
  function removeFrame(i) {
    const [f] = state.frames.splice(i, 1); if (f) URL.revokeObjectURL(f.url);
    if (!state.frames.length) { clearFootage(); return; }
    selectFrame(state.cur > i ? state.cur - 1 : state.cur, true);
    refit();
  }
  function clearFootage() {
    state.frames = []; state.frame = null; state.frameBlob = null; state.model = null; state.lut = null; state.after = null;
    $('frameInfo').textContent = 'No frame yet.'; $('quality').hidden = true;
    renderFrames(); draw(); updateButtons();
  }
  function renderFrames() {
    const strip = $('frameStrip'), n = state.frames.length;
    strip.hidden = !n || state.display === 'srgb';
    const tiles = $('frameTiles'); tiles.textContent = '';
    state.frames.forEach((f, i) => {
      const t = document.createElement('div');
      t.className = 'frame-tile' + (n > 1 && i === state.cur ? ' active' : '');
      t.tabIndex = 0; t.title = f.label + (n > 1 ? ' (click to preview this shot)' : '');
      t.innerHTML = '<img alt=""><div class="row2"><span></span><em hidden>auto</em></div><button type="button" class="x" aria-label="Remove frame">×</button>';
      t.querySelector('img').src = f.url;
      t.querySelector('span').textContent = f.short;
      t.querySelector('em').hidden = !f.auto;
      if (f.cdl) { const g = (state.shotBal || []).find((x) => x.frames.includes(f)); const b = document.createElement('div'); b.className = 'bal'; b.textContent = balanceText(g && g.bal); b.title = 'How this clip is evened out before the LUT'; t.insertBefore(b, t.querySelector('.x')); }
      t.querySelector('.x').hidden = n < 2;
      t.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); removeFrame(i); });
      const pick = () => { if (i !== state.cur) selectFrame(i); };
      t.addEventListener('click', pick);
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      tiles.appendChild(t);
    });
    $('frameAdd').hidden = n >= MAX_FRAMES;
    $('frameHint').hidden = n !== 1;
    $('frameClear').hidden = n < 2;
    $('balanceRow').hidden = !canBalance();
    $('balanceBox').checked = !!state.balance;
    if (canBalance()) $('balanceNote').textContent = state.balance ? shotGroups().length + ' clips, each corrected on node 1 before the LUT' : 'exposure and white balance, per clip';
    const sl = $('shotLabel');
    sl.hidden = n < 2;
    if (n > 1) sl.innerHTML = 'Previewing <strong>shot ' + (state.cur + 1) + ' of ' + n + '</strong> · one LUT for all';
  }
  $('frameClear').addEventListener('click', () => { const keep = state.frames[0]; state.frames.slice(1).forEach((f) => URL.revokeObjectURL(f.url)); state.frames = [keep]; selectFrame(0, true); refit(); });
  $('frameFileMulti').addEventListener('change', async (e) => { for (const f of [...e.target.files]) await setFrame(f, f.name, true, 'add'); e.target.value = ''; });

  async function setRawFrame(file, label) {
    if (state.display !== 'srgb') setMode('srgb');
    msg('Opening RAW file…'); await nextFrame();
    try {
      const raw = await window.LUTrepRaw.decode(file, { half: true });
      const autoEv = CC.rawAutoExposure(raw);
      state.frame = CC.rawToImage(raw, previewSize());
      state.raw = { camera: raw.camera, width: raw.fullWidth, height: raw.fullHeight, autoEv };
      state.frames.forEach((f) => URL.revokeObjectURL(f.url));
      state.frames = [{ img: state.frame, url: '', blob: file, label, name: (label || 'photo').replace(/\.[^.]+$/, ''), short: shortName(label), auto: false }];
      state.cur = 0; renderFrames();
      state.frameBlob = file;
      state.frameName = (label || 'photo').replace(/\.[^.]+$/, '');
      setSlider('exposure', autoEv); updateExposureSlider(); updateFormats();
      $('frameInfo').textContent = `${label} · RAW${raw.camera ? ' · ' + raw.camera : ''} · ${state.raw.width}×${state.raw.height}`;
      msg(`RAW opened. Exposure set to ${autoEv > 0 ? '+' : ''}${autoEv.toFixed(1)} stops automatically (Advanced → Exposure).`, 'ok');
      refit();
    } catch (e) {
      msg('Could not open that RAW file: ' + (e && e.message ? e.message : e) + '. Try exporting a JPEG from your editor instead.', 'err');
    }
  }
  function updateFormats() {
    const opt = $('tiffOption'), fmt = $('photoFormat');
    if (!opt || !fmt) return;
    opt.hidden = opt.disabled = !state.raw;
    if (!state.raw && fmt.value === 'image/tiff') fmt.value = 'image/jpeg';
  }

  // reference: click / drop / paste
  $('refFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) setReference(f, f.name); e.target.value = ''; });
  $('refFileMulti').addEventListener('change', async (e) => { for (const f of [...e.target.files]) await setReference(f, f.name); e.target.value = ''; });
  const add = $('refAdd');
  ['dragenter', 'dragover'].forEach((ev) => add.addEventListener(ev, (e) => { e.preventDefault(); add.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => add.addEventListener(ev, (e) => { e.preventDefault(); add.classList.remove('over'); }));
  add.addEventListener('drop', async (e) => { for (const f of [...e.dataTransfer.files].filter((x) => x.type.startsWith('image/'))) await setReference(f, f.name); });
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('refFileMulti').click(); } });
  const drop = $('refDrop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) setReference(f, f.name); });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('refFile').click(); } });
  window.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData || {}).items || []].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); setReference(item.getAsFile(), 'pasted still'); }
  });
  // frame: file or drop on preview
  $('frameFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) setFrame(f, f.name, true, 'replace'); e.target.value = ''; });
  const stage = $('stage');
  stage.addEventListener('dragover', (e) => e.preventDefault());
  stage.addEventListener('drop', (e) => { e.preventDefault(); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) setFrame(f, f.name, true); });

  // ------------------------------------------------------------ video / photo mode
  const MODE_LABELS = { rec709: 'Video', srgb: 'Photo' };
  function setMode(display) {
    state.display = display === 'srgb' ? 'srgb' : 'rec709';
    const photo = state.display === 'srgb';
    document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.display));
    $('step2Title').textContent = photo ? 'Your photo' : 'Your footage';
    $('frameLabel').textContent = photo ? 'Load photo…' : 'Load frame image…';
    $('profileRow').hidden = photo;
    if (photo) sel.value = 'rec709';
    if (photo && state.frames.length > 1) { // one photo at a time: keep the one on screen
      const keep = state.frames[state.cur]; state.frames.forEach((f) => { if (f !== keep) URL.revokeObjectURL(f.url); });
      state.frames = [keep]; state.cur = 0;
    }
    renderFrames();
    if (!photo && state.raw) { // RAW files are photos: leave them behind when switching to Video
      state.raw = null; state.frame = null; state.frameBlob = null; state.model = null; state.lut = null; state.after = null;
      state.frames = []; renderFrames();
      setSlider('exposure', 0); updateFormats(); draw();
      $('frameInfo').textContent = 'No frame yet.';
      msg('RAW files open in Photo mode. Load a video frame to continue.', 'muted');
    }
    updateExposureSlider();
    $('photoActions').hidden = !photo;
    $('xmpBtn').hidden = !photo || !!host;
    $('applyBtn').className = photo ? 'secondary' : 'primary';
    const av = $('aboutVideo'), ap = $('aboutPhoto');
    if (av && ap && !host) { av.hidden = photo; ap.hidden = !photo; }
    if (!state.frame) $('frameInfo').textContent = photo ? 'No photo yet. JPEG, PNG or camera RAW (CR2, CR3, NEF, ARW, DNG, RAF…).' : 'No frame yet.';
    try { localStorage.setItem('lutrep.mode', state.display); } catch (_) {}
    refit();
  }
  if (!host) {
    for (const d of CC.listDisplays()) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.mode = d.key; b.textContent = MODE_LABELS[d.key] || d.label; b.title = d.label;
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => setMode(d.key));
      $('modeSeg').appendChild(b);
    }
  } else {
    $('modeSeg').hidden = true;
  }

  // ------------------------------------------------------------ full-resolution photo export
  const nextFrame = () => new Promise((r) => setTimeout(r, 0));
  async function renderFullRes(bmp, maxArea) {
    let W = bmp.width, H = bmp.height, scale = 1;
    if (W * H > maxArea) { scale = Math.sqrt(maxArea / (W * H)); W = Math.floor(W * scale); H = Math.floor(H * scale); }
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const og = out.getContext('2d', { willReadFrequently: true });
    if (!og) return null;
    og.imageSmoothingQuality = 'high';
    og.drawImage(bmp, 0, 0, W, H); // whole photo once, then grade it in tiles (no seams, bounded memory per step)
    const T = 1024, total = Math.ceil(W / T) * Math.ceil(H / T); let done = 0;
    for (let y = 0; y < H; y += T) for (let x = 0; x < W; x += T) {
      const w = Math.min(T, W - x), h = Math.min(T, H - y);
      const id = og.getImageData(x, y, w, h);
      CC.applyLutToRGBA(state.lut, id.data);
      og.putImageData(id, x, y);
      if (++done % 4 === 0) { msg(`Grading full-resolution photo… ${Math.round((100 * done) / total)}%`); await nextFrame(); }
    }
    return { canvas: out, scaled: scale < 1, W, H };
  }
  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  /** Baseline uncompressed 16-bit RGB TIFF (sRGB). */
  function encodeTiff16(W, H, rgb16) {
    const tags = [[256, 4, 1, W], [257, 4, 1, H], [258, 3, 3, 0], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, 0],
      [274, 3, 1, 1], [277, 3, 1, 3], [278, 4, 1, H], [279, 4, 1, W * H * 6], [282, 5, 1, 0], [283, 5, 1, 0], [284, 3, 1, 1], [296, 3, 1, 2], [305, 2, 0, 0]];
    const software = 'LUTrep\0';
    const ifdSize = 2 + tags.length * 12 + 4, extra = 6 + 8 + 8 + software.length;
    const headerSize = 8 + ifdSize + extra + ((8 + ifdSize + extra) % 2);
    const buf = new ArrayBuffer(headerSize), v = new DataView(buf);
    v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, 8, true);
    let p = 8 + ifdSize; const bpsOff = p; p += 6; const xresOff = p; p += 8; const yresOff = p; p += 8; const swOff = p;
    v.setUint16(8, tags.length, true);
    tags.forEach(([tag, type, count, val], i) => {
      const o = 10 + i * 12; v.setUint16(o, tag, true); v.setUint16(o + 2, type, true);
      if (tag === 258) val = bpsOff; if (tag === 273) val = headerSize; if (tag === 282) val = xresOff; if (tag === 283) val = yresOff;
      if (tag === 305) { count = software.length; val = swOff; }
      v.setUint32(o + 4, count, true);
      if (type === 3 && count === 1) v.setUint16(o + 8, val, true); else v.setUint32(o + 8, val, true);
    });
    v.setUint32(10 + tags.length * 12, 0, true);
    for (let i = 0; i < 3; i++) v.setUint16(bpsOff + i * 2, 16, true);
    v.setUint32(xresOff, 300, true); v.setUint32(xresOff + 4, 1, true); v.setUint32(yresOff, 300, true); v.setUint32(yresOff + 4, 1, true);
    for (let i = 0; i < software.length; i++) v.setUint8(swOff + i, software.charCodeAt(i));
    return new Blob([buf, rgb16], { type: 'image/tiff' }); // little-endian Uint16 matches the 'II' header on all browsers' platforms
  }
  async function exportRaw(type) {
    msg('Decoding the full-resolution RAW… (this can take a few seconds)'); await nextFrame();
    let raw = await window.LUTrepRaw.decode(state.frameBlob, { half: false });
    const table = CC.rawEncodeTable(), lut = state.lut;
    const W = raw.width, H = raw.height, STEP = 128;
    if (type === 'image/tiff') {
      const out16 = new Uint16Array(W * H * 3);
      for (let y = 0; y < H; y += STEP) {
        CC.gradeRawRows(lut, raw, table, y, Math.min(H, y + STEP), null, out16);
        msg(`Grading full-resolution photo… ${Math.round((100 * Math.min(H, y + STEP)) / H)}%`); await nextFrame();
      }
      raw = null;
      msg('Saving TIFF…'); await nextFrame();
      return { blob: encodeTiff16(W, H, out16), W, H, scaled: false };
    }
    const tryRender = async (r) => {
      const c = document.createElement('canvas'); c.width = r.width; c.height = r.height;
      const g = c.getContext('2d'); if (!g) return null;
      for (let y = 0; y < r.height; y += STEP) {
        const h = Math.min(STEP, r.height - y), id = g.createImageData(r.width, h);
        CC.gradeRawRows(lut, r, table, y, y + h, id.data, null);
        g.putImageData(id, 0, y);
        msg(`Grading full-resolution photo… ${Math.round((100 * (y + h)) / r.height)}%`); await nextFrame();
      }
      msg('Saving…'); await nextFrame();
      const blob = await new Promise((res) => c.toBlob(res, type, 0.95));
      c.width = c.height = 0;
      return blob;
    };
    let blob = await tryRender(raw), scaled = false, outW = W, outH = H;
    if (!blob) { // too big for this browser's canvas: use the half-size decode instead
      raw = await window.LUTrepRaw.decode(state.frameBlob, { half: true });
      blob = await tryRender(raw); scaled = true; outW = raw.width; outH = raw.height;
    }
    if (!blob) throw new Error('your browser could not create an image this large');
    return { blob, W: outW, H: outH, scaled };
  }
  async function exportPhoto() {
    if (!state.lut || !state.frameBlob) return;
    const btn = $('photoBtn'); btn.disabled = true;
    try {
      if (state.raw) {
        const type = $('photoFormat').value, ext = { 'image/png': 'png', 'image/tiff': 'tif' }[type] || 'jpg';
        const r = await exportRaw(type);
        const name = `${state.frameName}_LUTrep.${ext}`;
        saveBlob(r.blob, name);
        msg(`Saved ${name} (${r.W}×${r.H}${r.scaled ? ', reduced to fit your browser' : ''}).`, 'ok');
        return;
      }
      msg('Reading full-resolution photo…'); await nextFrame();
      const bmp = await createImageBitmap(state.frameBlob);
      const type = $('photoFormat').value, ext = type === 'image/png' ? 'png' : 'jpg';
      let blob = null, res = null;
      // Try full size (up to 120 MP), then fall back to the 16.7 MP limit some browsers (e.g. Safari on iPhone) impose.
      for (const maxArea of [120e6, 16777216]) {
        res = await renderFullRes(bmp, maxArea);
        if (!res) continue;
        msg('Saving…'); await nextFrame();
        blob = await new Promise((r) => res.canvas.toBlob(r, type, 0.95));
        res.canvas.width = res.canvas.height = 0;
        if (blob) break;
      }
      if (bmp.close) bmp.close();
      if (!blob) throw new Error('your browser could not create an image this large');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${state.frameName}_LUTrep.${ext}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      msg(`Saved ${a.download} (${res.W}×${res.H}${res.scaled ? ', reduced to fit your browser' : ''}).`, 'ok');
    } catch (e) {
      msg('Could not export the photo: ' + e.message, 'err');
    } finally { updateButtons(); }
  }
  $('photoBtn').addEventListener('click', exportPhoto);

  // ------------------------------------------------------------ matching
  function refit() {
    const refs = activeRefs(), lookMode = state.refKind === 'look';
    if ((lookMode ? !state.look : !refs.length) || !state.frames.length) {
      state.model = null; state.lut = null; state.after = null; $('quality').hidden = true;
      draw(); updateButtons(); return;
    }
    try {
      const people = state.people && !!PEOPLE;
      updateBalance();
      if (canBalance()) renderFrames();
      state.model = CC.fit(state.frames.map((f) => f.fitImg || f.img), lookMode ? null : refs.map((r) => r.img), {
        weights: lookMode ? null : refs.map((r) => r.weight), profile: inputProfile(), exposure: state.settings.exposure, display: state.display,
        palette: lookMode ? state.look.palette : null,
        frameMasks: people ? state.frames.map((f) => f.masks || null) : null,
        refMasks: people && !lookMode ? refs.map((r) => (state.refs.find((x) => x.url === r.url) || r).masks || null) : null,
        focus: state.settings.focus,
      });
      rebuild();
      if (people) ensureMasks();
    } catch (e) { msg('Match failed: ' + e.message, 'err'); }
  }
  let qTimer = null;
  function rebuild() {
    if (!state.model) return;
    state.lut = CC.bakeLut(state.model, state.settings, 33);
    showFrame();
    clearTimeout(qTimer); qTimer = setTimeout(showQuality, 250); // the report waits until you stop dragging
  }
  /** Previews the current frame with the current LUT. */
  function showFrame() {
    if (!state.lut || !state.frame) { draw(); updateButtons(); return; }
    const conv = CC.bakeConversionLut(inputProfile(), state.settings.exposure, 33, state.display);
    state.before = CC.applyLutToImage(conv, state.frame);
    const cur = state.frames[state.cur];
    state.after = CC.applyLutToImage(state.lut, cur && cur.cdl ? cur.fitImg : state.frame);
    draw(); updateButtons();
  }
  function showQuality() {
    if (!state.model || !state.lut) return;
    const q = CC.lutQuality(state.lut, state.model), s = CC.matchScore(state.model, state.lut);
    const n = state.model.refCount || 1;
    $('qScore').textContent = s ? 'Colours ' + Math.round(Math.max(0, s.closer) * 100) + '% closer to ' + (state.refKind === 'look' ? 'the look' : 'the reference' + (n > 1 ? 's' : '')) : '';
    const nf = state.model.frameCount || 1;
    $('qScoreNote').textContent = (nf > 1 ? 'One LUT built from ' + nf + ' frames. ' : '') + (n > 1 && state.refKind !== 'look' ? 'Compared with all your stills combined. ' : '') + (state.refKind === 'look' ? 'Shows how far the colours moved towards the palette; your picture keeps its own content.' : state.settings.scene < 0.5 ? 'With a different scene, a lower number is normal: only the look is copied, not the content.' : '');
    const list = $('qList'); list.textContent = '';
    const items = q.warnings.length ? q.warnings.slice() : [{ level: 'ok', text: 'No problems found: smooth, no banding risk, no hue jumps.' }];
    const ag = state.model.agreement, act = activeRefs();
    if (ag && ag.outlier >= 0 && act[ag.outlier]) {
      const idx = state.refs.indexOf(state.refs.find((r) => r.url === act[ag.outlier].url));
      items.unshift({ level: 'warn', text: 'Still ' + (idx + 1) + ' looks different from the others. Check it shares the same look, or set its weight to off.' });
    }
    for (const w of items) { const li = document.createElement('li'); li.className = w.level; li.textContent = w.text; list.appendChild(li); }
    $('quality').hidden = false;
  }

  // ------------------------------------------------------------ preview
  const canvas = $('canvas'), g = canvas.getContext('2d'), divider = $('divider');
  function putPixels(px, w, h, x0, x1) {
    const img = new ImageData(new Uint8ClampedArray(px.buffer ? px : px), w, h);
    g.putImageData(img, 0, 0, x0, 0, x1 - x0, h);
  }
  function draw() {
    const v = state.view;
    const holdable = !!state.after && v !== 'ref';
    $('holdBtn').hidden = !holdable; $('holdBadge').hidden = !(holdable && state.holding);
    if (holdable && state.holding) { // the footage without the grade, full frame
      divider.hidden = true; $('empty').hidden = true;
      const { width: w, height: h } = state.frame; canvas.width = w; canvas.height = h;
      putPixels(state.before, w, h, 0, w); return;
    }
    const ref = state.refKind === 'look' ? (state.look ? { img: paletteImage(state.look.palette, 960, 540) } : null) : state.refs[state.refMode === 'multi' ? state.refView : 0];
    $('empty').hidden = !!(v === 'ref' ? ref : state.after);
    divider.hidden = !(v === 'split' && state.after);
    if (v === 'ref') {
      if (!ref) return;
      canvas.width = ref.img.width; canvas.height = ref.img.height;
      g.putImageData(new ImageData(new Uint8ClampedArray(ref.img.data), ref.img.width, ref.img.height), 0, 0);
      return;
    }
    if (!state.after) { g.clearRect(0, 0, canvas.width, canvas.height); return; }
    const { width: w, height: h } = state.frame;
    canvas.width = w; canvas.height = h;
    if (v === 'after') { putPixels(state.after, w, h, 0, w); return; }
    const sx = Math.round(w * state.split);
    putPixels(state.before, w, h, 0, sx);
    putPixels(state.after, w, h, sx, w);
    positionDivider();
  }
  function positionDivider() {
    // canvas is object-fit: contain inside the stage: work out the drawn box
    const sr = stage.getBoundingClientRect(), cw = canvas.width, ch = canvas.height;
    const s = Math.min(sr.width / cw, sr.height / ch), dw = cw * s, ox = (sr.width - dw) / 2;
    divider.style.left = (ox + dw * state.split) + 'px';
  }
  function setView(v) {
    state.view = v;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.dataset.view === v));
    draw();
  }
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));
  function hold(on) { if (state.holding === on) return; state.holding = on; $('holdBtn').classList.toggle('on', on); draw(); }
  const hb = $('holdBtn');
  hb.addEventListener('pointerdown', (e) => { hb.setPointerCapture(e.pointerId); hold(true); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => hb.addEventListener(ev, () => hold(false)));
  hb.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); hold(true); } });
  hb.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') hold(false); });
  const typing = (el) => el && (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && el.type !== 'range' || el.isContentEditable);
  document.addEventListener('keydown', (e) => { if ((e.key === 'b' || e.key === 'B') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(document.activeElement)) hold(true); });
  document.addEventListener('keyup', (e) => { if (e.key === 'b' || e.key === 'B') hold(false); });
  window.addEventListener('blur', () => hold(false));
  let dragging = false;
  divider.addEventListener('pointerdown', (e) => { dragging = true; divider.setPointerCapture(e.pointerId); });
  divider.addEventListener('pointerup', () => { dragging = false; });
  divider.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const sr = stage.getBoundingClientRect(), cw = canvas.width, ch = canvas.height;
    const s = Math.min(sr.width / cw, sr.height / ch), dw = cw * s, ox = (sr.width - dw) / 2;
    state.split = Math.min(1, Math.max(0, (e.clientX - sr.left - ox) / dw));
    draw();
  });
  window.addEventListener('resize', () => { if (state.view === 'split') positionDivider(); });

  // ------------------------------------------------------------ actions
  function updateButtons() {
    const ready = !!state.lut; $('applyBtn').disabled = !ready; $('exportBtn').disabled = !ready;
    $('photoBtn').disabled = !(ready && state.frameBlob);
    $('xmpBtn').disabled = !ready;
  }
  function msg(text, kind) {
    const m = $('msg');
    if (text && kind === 'ok') { m.textContent = ''; toast(text, kind); return; } // successes pop up and fade
    m.textContent = text; m.className = 'small ' + (kind || 'muted');
    if (text && kind === 'err') toast(text, kind);
  }
  function toast(text, kind) {
    const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = text;
    $('toasts').appendChild(t);
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, kind === 'err' ? 7000 : 4000);
  }
  function pulse(btn) { if (!btn) return; btn.classList.add('done'); setTimeout(() => btn.classList.remove('done'), 900); }
  async function busy(btn, fn) { // spinner while it runs, a green flash when it worked
    btn.classList.add('busy'); document.body.classList.add('busy');
    try { const ok = await fn(); if (ok !== false) pulse(btn); }
    finally { btn.classList.remove('busy'); document.body.classList.remove('busy'); }
  }
  function cubeText() {
    // For RAW photos, export a LUT for ordinary sRGB images (what photo editors apply LUTs to), not LUTrep's internal RAW encoding.
    const size = state.lutSize || 33;
    const lut = state.raw ? CC.bakeLut(state.model, state.settings, size, { inputProfile: 'rec709' })
      : size === 33 ? state.lut : CC.bakeLut(state.model, state.settings, size);
    return CC.toCube(lut, 'LUTrep - ' + refName() + (state.display === 'srgb' ? ' (sRGB)' : '') + (size !== 33 ? ' ' + size : ''));
  }
  function download(text, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = name + '.cube'; document.body.appendChild(a); a.click(); a.remove();
  }

  $('applyBtn').addEventListener('click', () => busy($('applyBtn'), async () => {
    if (!state.lut) return false;
    await new Promise((r) => setTimeout(r, 30)); // let the spinner paint before baking
    if (!host) { download(cubeText(), 'LUTrep_' + refName() + (state.display === 'srgb' ? '_sRGB' : '')); msg(state.display === 'srgb' ? 'LUT downloaded. The step-by-step guides show how to load it in your photo editor.' : 'LUT downloaded — load it on a node in your editor.', 'ok'); return true; }
    if (balanceOn() && state.shotBal) {
      const r = await host.applyShots(cubeText(), refName(), state.shotBal.map((g) => ({ key: g.key, tc: g.tc, cdl: CC.cdlStrings(g.bal.cdl) })));
      if (!r.ok) { msg(r.error, 'err'); return false; }
      msg('Grade applied to node 1 of ' + r.clips.length + (r.clips.length === 1 ? ' clip' : ' clips') + ', each evened out first.' + (r.failed && r.failed.length ? ' Could not reach ' + r.failed.length + ' (moved or deleted?).' : ''), r.failed && r.failed.length ? 'err' : 'ok');
      return true;
    }
    const r = await host.applyLut(cubeText(), refName());
    msg(r.ok ? `Grade applied to node 1 of “${r.clip}”.` : r.error, r.ok ? 'ok' : 'err');
    return r.ok;
  }));
  $('xmpBtn').addEventListener('click', async () => {
    if (!state.model) return;
    try {
      // Lightroom/Camera Raw apply looks to their own rendering of the photo, in sRGB: bake a display LUT (max 32 points).
      const lut = CC.bakeLut(state.model, state.settings, 32, { inputProfile: 'rec709' });
      const xmp = await CC.toAdobeProfile(lut, { name: 'LUTrep - ' + refName(), group: 'LUTrep' });
      saveBlob(new Blob([xmp], { type: 'application/rdf+xml' }), 'LUTrep_' + refName() + '.xmp');
      msg('Lightroom profile saved. In Lightroom Classic: Develop → Profile Browser → + → Import Profiles. It appears under “LUTrep”, with an Amount slider.', 'ok');
    } catch (e) { msg('Could not create the Lightroom profile: ' + e.message, 'err'); }
  });
  $('exportBtn').addEventListener('click', () => busy($('exportBtn'), async () => {
    if (!state.lut) return false;
    if (!host) { download(cubeText(), 'LUTrep_' + refName()); return true; }
    const r = await host.saveCube(cubeText(), 'LUTrep_' + refName());
    if (r.ok) msg('Saved ' + r.file, 'ok'); else if (!r.canceled) msg(r.error, 'err');
    return r.ok;
  }));

  // ------------------------------------------------------------ Resolve
  if (host) {
    const gh = $('ghLink'); if (gh) gh.hidden = true;
    const vl = $('verLink'); if (vl) vl.hidden = true;
    document.querySelectorAll('.web-only').forEach((el) => { el.hidden = true; });
    if (host.checkUpdate) host.checkUpdate().then((u) => {
      if (!u || !u.available) return;
      const c = $('updateChip');
      c.textContent = 'Update available: v' + u.latest;
      c.title = 'You have v' + u.current + '. Click to open the download page.';
      c.hidden = false;
      c.addEventListener('click', () => host.openDownloadPage());
    }).catch(() => {});
    document.querySelectorAll('.about').forEach((el) => { el.hidden = true; });
    $('status').hidden = false;
    $('grabBtn').hidden = false;
    $('applyBtn').textContent = 'Create grade';
    const pngBlob = (b64) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' });
    const grab = async (how) => {
      const r = await host.grabFrame();
      if (!r.ok) { msg(r.error, 'err'); return false; }
      await setFrame(pngBlob(r.png), 'Frame from “' + r.clip + '”', false, how, { shot: r.key ? { key: r.key, tc: r.tc, clip: r.clip } : null });
      const note = autoProfile([r.meta], state.frame);
      const lutNote = r.hadOtherLut ? 'Note: node 1 already had a LUT. “Create grade” will replace it — add a node first if you want to keep it.' : '';
      msg([note, lutNote].filter(Boolean).join(' '), lutNote || /looks like log|says/.test(note) ? 'err' : note ? 'ok' : 'muted');
      return true;
    };
    $('grabBtn').title = 'Start with the frame at the playhead. To add frames from other shots, use + under the preview.';
    $('grabBtn').addEventListener('click', () => busy($('grabBtn'), () => grab('replace')));
    // + under the preview: this frame, or let LUTrep pick frames across the timeline
    $('frameAddLabel').textContent = 'Add';
    const menu = $('frameMenu'), addBtn = $('frameAdd');
    addBtn.setAttribute('aria-haspopup', 'menu');
    const closeMenu = () => { menu.hidden = true; addBtn.setAttribute('aria-expanded', 'false'); };
    addBtn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; addBtn.setAttribute('aria-expanded', String(!menu.hidden)); if (!menu.hidden) $('addThisFrame').focus(); });
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { closeMenu(); addBtn.focus(); } });
    $('addThisFrame').addEventListener('click', () => { closeMenu(); busy(addBtn, () => grab('add')); });
    if (!host.pickFrames) $('addAutoFrames').hidden = true;
    $('addAutoFrames').addEventListener('click', () => {
      closeMenu();
      busy(addBtn, async () => {
        msg('Picking frames from your timeline…');
        const r = await host.pickFrames({ count: 10 });
        if (!r.ok) { msg(r.error, 'err'); return false; }
        const blobs = r.frames.map((f) => pngBlob(f.png));
        const small = await Promise.all(blobs.map((b) => decode(b, 256).catch(() => null)));
        const room = MAX_FRAMES - state.frames.length;
        const pick = CC.pickFrames(small, Math.min(6, room), state.frames.map((f) => f.img));
        for (const i of pick.picked) await setFrame(blobs[i], r.frames[i].clip + (r.frames[i].tc ? ' · ' + r.frames[i].tc : ''), false, state.frames.length ? 'add' : 'replace', { auto: true, short: r.frames[i].tc || shortName(r.frames[i].clip), shot: r.frames[i].key ? { key: r.frames[i].key, tc: r.frames[i].tc, clip: r.frames[i].clip } : null });
        const note = pick.picked.length ? autoProfile(pick.picked.map((i) => r.frames[i].meta), state.frame) : '';
        msg(pickMessage(pick) + (note ? ' ' + note : ''), pick.picked.length && !/looks like log|says/.test(note) ? 'ok' : 'err');
        return pick.picked.length > 0;
      });
    });
    const poll = async () => {
      const s = await host.status(); const c = $('status');
      c.className = 'chip ' + (s.ok ? 'ok' : 'err');
      c.textContent = s.ok ? '● ' + s.clip : s.error;
      c.title = c.textContent;
    };
    poll(); setInterval(poll, 4000);
  } else {
    $('applyBtn').textContent = 'Download LUT';
    $('exportBtn').hidden = true;
    $('frameAdd').title = 'Add a still exported from another shot';
    $('frameAdd').addEventListener('click', () => $('frameFileMulti').click());
  }
  state.balance = store.get('balance', '1') === '1';
  $('balanceBox').addEventListener('change', () => { state.balance = $('balanceBox').checked; store.set('balance', state.balance ? '1' : '0'); refit(); renderFrames(); });
  state.people = !!PEOPLE && store.get('people', host ? '1' : '0') === '1';
  updatePeopleUI();
  state.refMode = store.get('refMode', 'single') === 'multi' ? 'multi' : 'single';
  renderRefs(); updateExposureSlider(); updateApplyBar();
  setRefKind(store.get('refKind', 'image'));
  const ver = $('verLink'); if (ver && CC.VERSION) ver.textContent = 'v' + CC.VERSION + ' · What\'s new';

  // start in the mode from the link (#photo) or the last one used
  if (!host) {
    let start = 'rec709';
    try { start = localStorage.getItem('lutrep.mode') || start; } catch (_) {}
    if (/photo/i.test(location.hash)) start = 'srgb';
    if (/video/i.test(location.hash)) start = 'rec709';
    setMode(start);
  }
  updateButtons();
})();
