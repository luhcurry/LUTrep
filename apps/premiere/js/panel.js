/* LUTrep panel for Premiere Pro (UXP). MIT License. */
(function () {
  'use strict';
  const GL = window.LUTrep, codec = window.GLCodec, host = window.lutrepHost;
  const $ = (id) => document.getElementById(id);
  const PREVIEW_MAX = 560;

  const state = {
    settings: Object.assign({}, GL.DEFAULTS, { exposure: 0 }),
    ref: null, refName: 'reference', frame: null, model: null, lut: null,
    views: { before: null, after: null, ref: null }, view: 'after',
  };

  function msg(text, kind) { const m = $('msg'); m.textContent = text || ''; m.className = 'small ' + (kind || 'muted'); }
  const show = (el, on) => { el.classList.toggle('hidden', !on); };

  // ------------------------------------------------------------ controls
  const sel = $('profile');
  for (const p of GL.listProfiles()) { const o = document.createElement('option'); o.value = p.key; o.textContent = p.label; sel.appendChild(o); }
  sel.value = 'rec709';
  sel.addEventListener('change', () => refit());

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
    const d = { def, input, update: () => { out.textContent = GL.formatSlider(def, Number(input.value)); } };
    const onChange = () => { state.settings[def.key] = Number(input.value); d.update(); schedule(def.refit ? refit : rebuild); };
    input.addEventListener('input', onChange); input.addEventListener('change', onChange);
    d.update(); defs.push(d); parent.appendChild(wrap);
  }
  GL.SLIDERS.main.forEach((d) => makeSlider(d, $('sliders')));
  GL.SLIDERS.advanced.forEach((d) => makeSlider(d, $('advSliders')));
  $('advToggle').addEventListener('click', () => {
    const adv = $('advSliders'), open = adv.classList.contains('hidden');
    show(adv, open); $('advToggle').textContent = open ? 'Hide advanced ▾' : 'Show advanced ▸';
  });
  $('resetBtn').addEventListener('click', () => {
    Object.assign(state.settings, GL.DEFAULTS, { exposure: 0 });
    defs.forEach((d) => { d.input.value = state.settings[d.def.key]; d.update(); });
    refit();
  });

  let timer = null;
  function schedule(fn) { clearTimeout(timer); timer = setTimeout(fn, 120); }

  // ------------------------------------------------------------ images
  function load(bytes) { return codec.downscale(codec.decode(bytes), 640); }

  $('refBtn').addEventListener('click', async () => {
    const r = await host.pickImage();
    if (!r.ok) { if (!r.canceled) msg(r.error, 'err'); return; }
    try {
      state.ref = load(r.bytes);
      state.refName = (r.name || 'reference').replace(/\.[^.]+$/, '');
      $('refName').textContent = r.name;
      const t = codec.downscale(state.ref, 360);
      $('refThumb').src = codec.toDataUrl(t.data, t.width, t.height); show($('refThumb'), true);
      state.views.ref = null;
      refit();
    } catch (e) { msg('Could not read that image: ' + e.message, 'err'); }
  });

  async function setFrame(bytes, label) {
    try {
      state.frame = load(bytes);
      $('frameInfo').textContent = label + ' · ' + state.frame.width + '×' + state.frame.height;
      refit();
    } catch (e) { msg('Could not read the frame: ' + e.message, 'err'); }
  }
  $('grabBtn').addEventListener('click', async () => {
    msg('Exporting frame from Premiere…');
    const r = await host.grabFrame();
    if (!r.ok) { msg(r.error, 'err'); return; }
    msg('');
    await setFrame(r.bytes, 'Frame from “' + r.clip + '”');
  });
  $('frameBtn').addEventListener('click', async () => {
    const r = await host.pickImage();
    if (!r.ok) { if (!r.canceled) msg(r.error, 'err'); return; }
    await setFrame(r.bytes, r.name);
  });

  // ------------------------------------------------------------ matching
  function refit() {
    if (!state.ref || !state.frame) { updateButtons(); return; }
    try {
      state.model = GL.fit(state.frame, state.ref, { profile: sel.value, exposure: state.settings.exposure });
      rebuild();
    } catch (e) { msg('Match failed: ' + e.message, 'err'); }
  }
  function rebuild() {
    if (!state.model) return;
    state.lut = GL.bakeLut(state.model, state.settings, 33);
    const small = codec.downscale(state.frame, PREVIEW_MAX);
    const conv = GL.bakeConversionLut(sel.value, state.settings.exposure, 33);
    state.views.before = codec.toDataUrl(GL.applyLutToImage(conv, small), small.width, small.height);
    state.views.after = codec.toDataUrl(GL.applyLutToImage(state.lut, small), small.width, small.height);
    draw(); updateButtons();
  }

  // ------------------------------------------------------------ preview
  function draw() {
    if (state.view === 'ref' && state.ref && !state.views.ref) {
      const r = codec.downscale(state.ref, PREVIEW_MAX); state.views.ref = codec.toDataUrl(r.data, r.width, r.height);
    }
    const src = state.views[state.view];
    show($('preview'), !!src); show($('empty'), !src);
    if (src) $('preview').src = src;
  }
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    state.view = t.getAttribute('data-view'); draw();
  }));

  // ------------------------------------------------------------ actions
  function updateButtons() { const ready = !!state.lut; $('applyBtn').disabled = !ready; $('exportBtn').disabled = !ready; }
  const cubeText = () => GL.toCube(state.lut, 'LUTrep - ' + state.refName);

  $('applyBtn').addEventListener('click', async () => {
    if (!state.lut) return;
    msg('Saving look…');
    const r = await host.applyLut(cubeText(), state.refName, { autoApply: $('autoApply').checked });
    if (!r.ok) { msg(r.error, 'err'); return; }
    if (r.applied > 0) { msg(`Added to ${r.applied} clip${r.applied > 1 ? 's' : ''} as a Lumetri Color effect. LUT saved to ${r.file}`, 'ok'); return; }
    msg('LUT saved (path copied to clipboard): ' + r.file +
      ' — In Lumetri Color → Creative → Look, choose Browse… and paste the path. After restarting Premiere it also appears in the Look list.' +
      (r.note ? ' (' + r.note + ')' : ''), 'ok');
  });
  $('exportBtn').addEventListener('click', async () => {
    if (!state.lut) return;
    const r = await host.saveCube(cubeText(), 'LUTrep_' + state.refName);
    if (r.ok) msg('Saved ' + r.file, 'ok'); else if (!r.canceled) msg(r.error, 'err');
  });

  // ------------------------------------------------------------ status
  async function poll() {
    const s = await host.status(); const c = $('status');
    c.className = 'chip ' + (s.ok ? 'ok' : 'err');
    c.textContent = s.ok ? '● ' + s.clip : s.error;
  }
  poll(); setInterval(poll, 5000);
  updateButtons();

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
