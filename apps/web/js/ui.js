/* LUTrep panel UI (runs sandboxed; talks to Resolve through window.lutrepHost when present). */
(function () {
  'use strict';
  const CC = window.LUTrep;
  const host = window.lutrepHost || null;
  const $ = (id) => document.getElementById(id);

  const MAIN = CC.SLIDERS.main.map((d) => Object.assign({ fmt: (v) => CC.formatSlider(d, v) }, d));
  const ADV = CC.SLIDERS.advanced.map((d) => Object.assign({ fmt: (v) => CC.formatSlider(d, v) }, d));

  const state = {
    settings: Object.assign({}, CC.DEFAULTS, { exposure: 0 }),
    ref: null, refName: 'reference', frame: null, model: null, lut: null,
    before: null, after: null, view: 'split', split: 0.5,
  };

  // ------------------------------------------------------------ setup
  const sel = $('profile');
  for (const p of CC.listProfiles()) { const o = document.createElement('option'); o.value = p.key; o.textContent = p.label; sel.appendChild(o); }
  sel.addEventListener('change', refit);

  function makeSlider(def, parent) {
    const wrap = document.createElement('div'); wrap.className = 'slider';
    const id = 's_' + def.key;
    wrap.innerHTML = `<label for="${id}"></label><output></output><input id="${id}" type="range">` + (def.ends ? '<div class="ends"><span></span><span></span></div>' : '');
    wrap.querySelector('label').textContent = def.label;
    if (def.tip) wrap.title = def.tip;
    const input = wrap.querySelector('input'), out = wrap.querySelector('output');
    Object.assign(input, { min: def.min, max: def.max, step: def.step, value: state.settings[def.key] });
    if (def.ends) { const s = wrap.querySelectorAll('.ends span'); s[0].textContent = def.ends[0]; s[1].textContent = def.ends[1]; }
    const show = () => { out.textContent = def.fmt(+input.value); };
    input.addEventListener('input', () => { state.settings[def.key] = +input.value; show(); def.refit ? schedule(refit) : schedule(rebuild); });
    def.input = input; def.show = show; show();
    parent.appendChild(wrap);
  }
  MAIN.forEach((d) => makeSlider(d, $('sliders')));
  ADV.forEach((d) => makeSlider(d, $('advSliders')));
  $('resetBtn').addEventListener('click', () => {
    Object.assign(state.settings, CC.DEFAULTS, { exposure: 0 });
    [...MAIN, ...ADV].forEach((d) => { d.input.value = state.settings[d.key]; d.show(); });
    refit();
  });

  let timer = null;
  function schedule(fn) { clearTimeout(timer); timer = setTimeout(fn, 40); }

  // ------------------------------------------------------------ images
  async function decode(blob, maxSide) {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h);
    return { width: w, height: h, data: d.data, channels: 4 };
  }

  async function setReference(blob, name) {
    try {
      state.ref = await decode(blob, 640);
      state.refName = (name || 'reference').replace(/\.[^.]+$/, '');
      const t = $('refThumb'); t.src = URL.createObjectURL(blob); t.hidden = false; $('refHint').hidden = true;
      msg('');
      refit();
    } catch (e) { msg('Could not read that image: ' + e.message, 'err'); }
  }
  async function setFrame(blob, label) {
    try {
      state.frame = await decode(blob, 640);
      $('frameInfo').textContent = label + ' · ' + state.frame.width + '×' + state.frame.height;
      refit();
    } catch (e) { msg('Could not read the frame: ' + e.message, 'err'); }
  }

  // reference: click / drop / paste
  $('refFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) setReference(f, f.name); });
  const drop = $('refDrop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) setReference(f, f.name); });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('refFile').click(); } });
  window.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData || {}).items || []].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); setReference(item.getAsFile(), 'pasted reference'); }
  });
  // frame: file or drop on preview
  $('frameFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) setFrame(f, f.name); });
  const stage = $('stage');
  stage.addEventListener('dragover', (e) => e.preventDefault());
  stage.addEventListener('drop', (e) => { e.preventDefault(); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) setFrame(f, f.name); });

  // ------------------------------------------------------------ matching
  function refit() {
    if (!state.ref || !state.frame) { updateButtons(); return; }
    try {
      state.model = CC.fit(state.frame, state.ref, { profile: sel.value, exposure: state.settings.exposure });
      rebuild();
    } catch (e) { msg('Match failed: ' + e.message, 'err'); }
  }
  function rebuild() {
    if (!state.model) return;
    state.lut = CC.bakeLut(state.model, state.settings, 33);
    const conv = CC.bakeConversionLut(sel.value, state.settings.exposure, 33);
    state.before = CC.applyLutToImage(conv, state.frame);
    state.after = CC.applyLutToImage(state.lut, state.frame);
    draw(); updateButtons();
  }

  // ------------------------------------------------------------ preview
  const canvas = $('canvas'), g = canvas.getContext('2d'), divider = $('divider');
  function putPixels(px, w, h, x0, x1) {
    const img = new ImageData(new Uint8ClampedArray(px.buffer ? px : px), w, h);
    g.putImageData(img, 0, 0, x0, 0, x1 - x0, h);
  }
  function draw() {
    const v = state.view;
    $('empty').hidden = !!(v === 'ref' ? state.ref : state.after);
    divider.hidden = !(v === 'split' && state.after);
    if (v === 'ref') {
      if (!state.ref) return;
      canvas.width = state.ref.width; canvas.height = state.ref.height;
      g.putImageData(new ImageData(new Uint8ClampedArray(state.ref.data), state.ref.width, state.ref.height), 0, 0);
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
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    state.view = t.dataset.view; draw();
  }));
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
  function updateButtons() { const ready = !!state.lut; $('applyBtn').disabled = !ready; $('exportBtn').disabled = !ready; }
  function msg(text, kind) { const m = $('msg'); m.textContent = text; m.className = 'small ' + (kind || 'muted'); }
  function cubeText() { return CC.toCube(state.lut, 'LUTrep - ' + state.refName); }
  function download(text, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = name + '.cube'; document.body.appendChild(a); a.click(); a.remove();
  }

  $('applyBtn').addEventListener('click', async () => {
    if (!state.lut) return;
    if (!host) { download(cubeText(), 'LUTrep_' + state.refName); msg('LUT downloaded — load it on a node in your editor.', 'ok'); return; }
    msg('Applying…');
    const r = await host.applyLut(cubeText(), state.refName);
    msg(r.ok ? `Grade applied to node 1 of “${r.clip}”.` : r.error, r.ok ? 'ok' : 'err');
  });
  $('exportBtn').addEventListener('click', async () => {
    if (!state.lut) return;
    if (!host) { download(cubeText(), 'LUTrep_' + state.refName); return; }
    const r = await host.saveCube(cubeText(), 'LUTrep_' + state.refName);
    if (r.ok) msg('Saved ' + r.file, 'ok'); else if (!r.canceled) msg(r.error, 'err');
  });

  // ------------------------------------------------------------ Resolve
  if (host) {
    const gh = $('ghLink'); if (gh) gh.hidden = true;
    document.querySelectorAll('.about').forEach((el) => { el.hidden = true; });
    $('status').hidden = false;
    $('grabBtn').hidden = false;
    $('applyBtn').textContent = 'Create grade';
    $('grabBtn').addEventListener('click', async () => {
      msg('Grabbing frame from Resolve…');
      const r = await host.grabFrame();
      if (!r.ok) { msg(r.error, 'err'); return; }
      const bytes = Uint8Array.from(atob(r.png), (c) => c.charCodeAt(0));
      await setFrame(new Blob([bytes], { type: 'image/png' }), 'Frame from “' + r.clip + '”');
      msg(r.hadOtherLut ? 'Note: node 1 already had a LUT. “Create grade” will replace it — add a node first if you want to keep it.' : '', r.hadOtherLut ? 'err' : 'muted');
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
  }
  updateButtons();
})();
