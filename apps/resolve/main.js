// LUTrep — DaVinci Resolve Studio Workflow Integration (Electron main process)
'use strict';
const electron = require('electron');
const { app, BrowserWindow, ipcMain, dialog, shell } = electron;
const path = require('path');
const fs = require('fs');
const os = require('os');

const PLUGIN_ID = 'com.lutrep.resolve';
const NEUTRAL_LUT = '_neutral.cube';

// ---------------------------------------------------------------- paths
function lutRoot() {
  if (process.platform === 'darwin') return '/Library/Application Support/Blackmagic Design/DaVinci Resolve/LUT';
  return path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'LUT');
}
const lutrepLutDir = () => path.join(lutRoot(), 'LUTrep');
const backupLutDir = () => path.join(os.homedir(), 'Documents', 'LUTrep LUTs');

// ---------------------------------------------------------------- Resolve connection
let wi = null;       // WorkflowIntegration module
let resolve = null;  // Resolve object

async function connect() {
  if (resolve) return resolve;
  const modPath = path.join(__dirname, 'WorkflowIntegration.node');
  if (!fs.existsSync(modPath)) throw new Error('WorkflowIntegration.node is missing — please run the LUTrep installer again.');
  wi = require(modPath);
  const ok = typeof wi.InitializePromise === 'function' ? await wi.InitializePromise(PLUGIN_ID) : await wi.Initialize(PLUGIN_ID);
  if (!ok) throw new Error('Resolve refused the connection. Is this DaVinci Resolve Studio?');
  resolve = typeof wi.GetResolvePromise === 'function' ? await wi.GetResolvePromise() : await wi.GetResolve();
  if (!resolve) throw new Error('Could not reach Resolve.');
  return resolve;
}

async function context() {
  const r = await connect();
  const pm = await r.GetProjectManager();
  const project = pm && await pm.GetCurrentProject();
  if (!project) throw new Error('Open a project in Resolve first.');
  const timeline = await project.GetCurrentTimeline();
  if (!timeline) throw new Error('Open a timeline first.');
  const item = await timeline.GetCurrentVideoItem();
  if (!item) throw new Error('Put the playhead over a clip on the timeline.');
  let graph = null;
  try { graph = typeof item.GetNodeGraph === 'function' ? await item.GetNodeGraph() : null; } catch (_) { graph = null; }
  return { r, project, timeline, item, graph };
}

async function getLut(ctx, node) {
  try { if (ctx.graph && ctx.graph.GetLUT) return (await ctx.graph.GetLUT(node)) || ''; } catch (_) {}
  try { if (ctx.item.GetLUT) return (await ctx.item.GetLUT(node)) || ''; } catch (_) {}
  return '';
}

/** Sets a LUT on a node, trying the relative path (preferred by Resolve) then the absolute path. */
async function setLut(ctx, node, relPath, absPath) {
  try { await ctx.project.RefreshLUTList(); } catch (_) {}
  const candidates = [relPath, relPath.split(path.sep).join('/'), absPath].filter(Boolean);
  for (const p of candidates) {
    for (const target of [ctx.graph, ctx.item]) {
      if (!target || typeof target.SetLUT !== 'function') continue;
      try { if (await target.SetLUT(node, p)) return p; } catch (_) {}
    }
  }
  return null;
}

function ensureLutDir() {
  const dir = lutrepLutDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return dir;
  } catch (e) {
    throw new Error('LUTrep cannot write to Resolve\'s LUT folder (' + dir + '). Run the installer again — it sets this folder up.');
  }
}

function writeNeutral(dir) {
  const f = path.join(dir, NEUTRAL_LUT);
  if (!fs.existsSync(f)) {
    fs.writeFileSync(f, 'TITLE "LUTrep neutral"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n');
  }
  return f;
}

const safeName = (s) => String(s || 'clip').replace(/[^a-zA-Z0-9 _.-]+/g, '').trim().slice(0, 40) || 'clip';

// ---------------------------------------------------------------- IPC
ipcMain.handle('resolve:status', async () => {
  try {
    const ctx = await context();
    const name = await ctx.item.GetName();
    let nodes = null;
    try { nodes = ctx.graph && ctx.graph.GetNumNodes ? await ctx.graph.GetNumNodes() : (ctx.item.GetNumNodes ? await ctx.item.GetNumNodes() : null); } catch (_) {}
    return { ok: true, clip: name, nodes };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

/**
 * Grabs the frame under the playhead as PNG bytes, with node 1's LUT neutralised so LUTrep sees the clip as it comes
 * from the camera (the user's own LUT is put back afterwards).
 */
/** Text Resolve knows about the clip that names its camera and log curve (for the automatic camera profile). */
async function clipMeta(item) {
  const out = [];
  try {
    const mpi = typeof item.GetMediaPoolItem === 'function' ? await item.GetMediaPoolItem() : null;
    if (!mpi) return out;
    const keys = ['Camera Type', 'Camera Manufacturer', 'Gamma Notes', 'Color Space Notes', 'Input Color Space', 'Video Codec', 'File Name', 'Format', 'Camera Notes', 'LUT Used'];
    let meta = {}, props = {};
    try { meta = (await mpi.GetMetadata()) || {}; } catch (_) {}
    try { props = (await mpi.GetClipProperty()) || {}; } catch (_) {}
    for (const k of keys) for (const src of [meta, props]) if (src && typeof src[k] === 'string' && src[k].trim()) out.push(src[k].trim().slice(0, 200));
  } catch (_) {}
  return out;
}

/** Which clip the playhead is on (so per-shot balance can find it again) and where. */
async function shotKey(ctx) {
  let key = '', tc = '';
  try { if (typeof ctx.item.GetUniqueId === 'function') key = String((await ctx.item.GetUniqueId()) || ''); } catch (_) {}
  try { if (!key) key = (await ctx.item.GetName()) + '@' + (await ctx.item.GetStart()); } catch (_) {}
  try { tc = await ctx.timeline.GetCurrentTimecode(); } catch (_) {}
  return { key, tc };
}

async function grabHere(ctx, tmp, tag) {
  try { await ctx.r.OpenPage('color'); } catch (_) {}
  const dir = ensureLutDir();
  const prev = await getLut(ctx, 1);
  const neutralAbs = writeNeutral(dir);
  const neutralSet = await setLut(ctx, 1, path.join('LUTrep', NEUTRAL_LUT), neutralAbs);
  let still = null;
  try { still = await ctx.timeline.GrabStill(); } finally {
    if (neutralSet && prev && !/LUTrep/i.test(prev)) await setLut(ctx, 1, prev, prev); // put the user's own LUT back
  }
  if (!still) throw new Error('Resolve could not grab a still. Make sure the Color page viewer shows the clip.');
  const gallery = await ctx.project.GetGallery();
  const album = await gallery.GetCurrentStillAlbum();
  const prefix = 'lutrep_' + tag;
  const exported = await album.ExportStills([still], tmp, prefix, 'png');
  try { await album.DeleteStills([still]); } catch (_) {}
  if (!exported) throw new Error('Resolve could not export the still.');
  const file = fs.readdirSync(tmp).filter((f) => f.startsWith(prefix) && /\.png$/i.test(f)).map((f) => path.join(tmp, f))[0];
  if (!file) throw new Error('Exported still not found.');
  const shot = await shotKey(ctx);
  return { png: fs.readFileSync(file).toString('base64'), clip: await ctx.item.GetName(), key: shot.key, tc: shot.tc, meta: await clipMeta(ctx.item), hadOtherLut: !!(prev && !/LUTrep/i.test(prev)) };
}

ipcMain.handle('resolve:grabFrame', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lutrep-'));
  try {
    const ctx = await context();
    return Object.assign({ ok: true }, await grabHere(ctx, tmp, 'frame'));
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }
});

// ---------------------------------------------------------------- pick frames across the timeline
/** Timecode (non-drop) for a timeline frame number. */
function frameToTc(frame, fps, startFrame, startTc) {
  const f = Math.round(fps) || 24;
  const p = String(startTc || '00:00:00:00').split(/[:;]/).map(Number);
  let n = ((p[0] * 60 + p[1]) * 60 + p[2]) * f + p[3] + (frame - startFrame);
  if (n < 0) n = 0;
  const pad = (x) => String(x).padStart(2, '0');
  return [Math.floor(n / (3600 * f)), Math.floor(n / (60 * f)) % 60, Math.floor(n / f) % 60, n % f].map(pad).join(':');
}
/**
 * Candidate frames for "Pick frames for me": frames from the clips on video track 1 (spread across the timeline,
 * up to `count`), or `count` frames across the clip if the timeline has just one. The panel then chooses the
 * most useful ones and skips fades and titles. The playhead is put back where it was.
 */
ipcMain.handle('resolve:pickFrames', async (_e, opts) => {
  const count = Math.max(2, Math.min(16, (opts && opts.count) || 10));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lutrep-'));
  let ctx = null, back = null;
  try {
    ctx = await context();
    const tl = ctx.timeline;
    back = await tl.GetCurrentTimecode();
    const fps = parseFloat(await tl.GetSetting('timelineFrameRate')) || 24;
    const startFrame = await tl.GetStartFrame(), startTc = await tl.GetStartTimecode();
    const items = ((await tl.GetItemListInTrack('video', 1)) || []).filter(Boolean);
    let frames = [];
    if (items.length > 1) { // spread across the clips; several per clip when there are few clips
      const use = items.length > count ? Array.from({ length: count }, (_, k) => items[Math.floor(k * items.length / count)]) : items;
      const per = Math.max(1, Math.floor(count / use.length));
      for (const it of use) {
        const a = await it.GetStart(), b = await it.GetEnd();
        for (let j = 0; j < per; j++) frames.push(Math.round(a + (b - a) * (j + 0.5) / per));
      }
    } else {
      const it = items[0] || ctx.item, a = await it.GetStart(), b = await it.GetEnd();
      for (let k = 0; k < count; k++) frames.push(Math.round(a + (b - a) * (k + 0.5) / count));
    }
    const out = [];
    for (let k = 0; k < frames.length; k++) {
      const tc = frameToTc(frames[k], fps, startFrame, startTc);
      if (!(await tl.SetCurrentTimecode(tc))) continue;
      try {
        const here = await context();
        const g = await grabHere(here, tmp, 'pick' + k);
        out.push({ png: g.png, clip: g.clip, key: g.key, tc, meta: g.meta });
      } catch (_) { /* a gap or an unreadable clip: skip it */ }
    }
    if (!out.length) throw new Error('Could not grab any frames from this timeline.');
    return { ok: true, frames: out };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    try { if (ctx && back) await ctx.timeline.SetCurrentTimecode(back); } catch (_) {}
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }
});

ipcMain.handle('resolve:applyLut', async (_e, cubeText, label) => {
  try {
    if (typeof cubeText !== 'string' || !cubeText.startsWith('#') || cubeText.length > 10e6) throw new Error('Invalid LUT data.');
    const ctx = await context();
    const dir = ensureLutDir();
    const clip = safeName(await ctx.item.GetName());
    const fname = `${clip}_${safeName(label)}_${Date.now().toString(36)}.cube`;
    const abs = path.join(dir, fname);
    fs.writeFileSync(abs, cubeText);
    try { fs.mkdirSync(backupLutDir(), { recursive: true }); fs.writeFileSync(path.join(backupLutDir(), fname), cubeText); } catch (_) {}
    const used = await setLut(ctx, 1, path.join('LUTrep', fname), abs);
    if (!used) return { ok: false, error: 'LUT saved to ' + abs + ' but Resolve would not apply it. In the Color page, right-click node 1 → LUT → LUTrep to apply it by hand.', file: abs };
    return { ok: true, file: abs, clip };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// 1.6: per-shot balance. One LUT for every shot; each clip gets its own CDL on node 1 (applied before the LUT
// in the same node) so the shots are evened out first. shots: [{key, tc, cdl: {Slope, Offset, Power, Saturation}}]
ipcMain.handle('resolve:applyShots', async (_e, cubeText, label, shots) => {
  let ctx = null, back = null;
  try {
    if (typeof cubeText !== 'string' || !cubeText.startsWith('#') || cubeText.length > 10e6) throw new Error('Invalid LUT data.');
    if (!Array.isArray(shots) || !shots.length || shots.length > 64) throw new Error('No shots to apply.');
    const num3 = (t) => typeof t === 'string' && /^-?[0-9.]+ -?[0-9.]+ -?[0-9.]+$/.test(t);
    const valid = (s) => s && typeof s.tc === 'string' && /^[0-9:;]+$/.test(s.tc) && s.cdl && num3(s.cdl.Slope) && num3(s.cdl.Offset) && num3(s.cdl.Power);
    if (!shots.every(valid)) throw new Error('Invalid shot data.');
    ctx = await context();
    back = await ctx.timeline.GetCurrentTimecode();
    const dir = ensureLutDir();
    const fname = `shots_${safeName(label)}_${Date.now().toString(36)}.cube`, abs = path.join(dir, fname);
    fs.writeFileSync(abs, cubeText);
    try { fs.mkdirSync(backupLutDir(), { recursive: true }); fs.writeFileSync(path.join(backupLutDir(), fname), cubeText); } catch (_) {}
    const done = [], failed = [];
    for (const s of shots) {
      try {
        if (!(await ctx.timeline.SetCurrentTimecode(s.tc))) throw new Error('timecode');
        const here = await context();
        const name = await here.item.GetName();
        const key = (await shotKey(here)).key;
        if (s.key && key && key !== s.key) throw new Error('clip moved');
        const okCdl = await here.item.SetCDL({ NodeIndex: '1', Slope: s.cdl.Slope, Offset: s.cdl.Offset, Power: s.cdl.Power, Saturation: '1' });
        const used = await setLut(here, 1, path.join('LUTrep', fname), abs);
        if (!used || !okCdl) throw new Error('apply');
        done.push(name);
      } catch (_) { failed.push(s.tc); }
    }
    if (!done.length) return { ok: false, error: 'LUT saved to ' + abs + ' but Resolve would not apply it to the shots. In the Color page, right-click node 1 → LUT → LUTrep to apply it by hand.', file: abs };
    return { ok: true, file: abs, clips: done, failed };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    try { if (ctx && back) await ctx.timeline.SetCurrentTimecode(back); } catch (_) {}
  }
});

ipcMain.handle('file:saveCube', async (_e, cubeText, suggested) => {
  if (typeof cubeText !== 'string' || !cubeText.startsWith('#')) return { ok: false, error: 'Invalid LUT data.' };
  const res = await dialog.showSaveDialog(win, {
    title: 'Export LUT', defaultPath: path.join(os.homedir(), 'Documents', safeName(suggested) + '.cube'),
    filters: [{ name: 'Cube LUT', extensions: ['cube'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  fs.writeFileSync(res.filePath, cubeText);
  return { ok: true, file: res.filePath };
});

// ---------------------------------------------------------------- update check
// Asks GitHub once per panel session for the latest release. Sends no data about you or your project.
const DOWNLOAD_PAGE = 'https://luhcurry.github.io/LUTrep/download.html';
let updateCache = null;
const newer = (a, b) => { // is version a newer than b?
  const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
function latestRelease() {
  return new Promise((resolveP) => {
    const req = require('https').get('https://api.github.com/repos/luhcurry/LUTrep/releases/latest',
      { headers: { 'User-Agent': 'LUTrep-Resolve', Accept: 'application/vnd.github+json' }, timeout: 8000 }, (res) => {
        let body = ''; res.on('data', (d) => { body += d; });
        res.on('end', () => { try { resolveP(res.statusCode === 200 ? JSON.parse(body).tag_name : null); } catch (_) { resolveP(null); } });
      });
    req.on('timeout', () => req.destroy()); req.on('error', () => resolveP(null));
  });
}
ipcMain.handle('app:checkUpdate', async () => {
  if (!updateCache) {
    const current = require('./package.json').version;
    const tag = await latestRelease();
    updateCache = { current, latest: tag ? tag.replace(/^v/, '') : null, available: !!tag && newer(tag, current) };
  }
  return updateCache;
});
ipcMain.handle('app:openDownloadPage', () => shell.openExternal(DOWNLOAD_PAGE));

ipcMain.handle('file:revealLuts', async () => {
  const d = fs.existsSync(lutrepLutDir()) ? lutrepLutDir() : backupLutDir();
  fs.mkdirSync(d, { recursive: true });
  await shell.openPath(d);
  return { ok: true };
});

// ---------------------------------------------------------------- panel files
// The panel is served from lutrep://panel/ rather than file://, so it behaves like a web page: WebAssembly
// (people detection) and its model load normally. Only files inside the plugin folder are served.
const SCHEME = 'lutrep';
let useScheme = false;
try {
  electron.protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
  useScheme = true;
} catch (_) { useScheme = false; }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.json': 'application/json' };
function servePanel() {
  const { protocol } = electron;
  const resolveFile = (url) => {
    const rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(__dirname, rel));
    if (!file.startsWith(__dirname + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
    return file;
  };
  if (typeof protocol.handle === 'function') {
    protocol.handle(SCHEME, (req) => {
      const file = resolveFile(req.url);
      if (!file) return new Response('Not found', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    });
    return true;
  }
  if (typeof protocol.registerBufferProtocol === 'function') { // older Electron
    protocol.registerBufferProtocol(SCHEME, (req, cb) => {
      const file = resolveFile(req.url);
      cb(file ? { mimeType: MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', data: fs.readFileSync(file) } : { error: -6 });
    });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- window
let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 470, height: 900, minWidth: 400, minHeight: 600, show: false,
    title: 'LUTrep', backgroundColor: '#141416', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  win.once('ready-to-show', () => win.show());
  let served = false;
  if (useScheme) { try { served = servePanel(); } catch (_) { served = false; } }
  if (served) win.loadURL(SCHEME + '://panel/index.html');
  else win.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(createWindow);
app.on('before-quit', () => { try { if (wi && wi.CleanUp) wi.CleanUp(); } catch (_) {} });
app.on('window-all-closed', () => app.quit());
