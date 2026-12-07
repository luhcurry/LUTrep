// LUTrep — DaVinci Resolve Studio Workflow Integration (Electron main process)
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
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

ipcMain.handle('resolve:grabFrame', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lutrep-'));
  try {
    const ctx = await context();
    try { await ctx.r.OpenPage('color'); } catch (_) {}
    const dir = ensureLutDir();
    // Neutralise node 1's LUT while grabbing so we analyse the clip as it comes from the camera.
    const prev = await getLut(ctx, 1);
    const neutralAbs = writeNeutral(dir);
    const neutralSet = await setLut(ctx, 1, path.join('LUTrep', NEUTRAL_LUT), neutralAbs);
    const still = await ctx.timeline.GrabStill();
    if (!still) throw new Error('Resolve could not grab a still. Make sure the Color page viewer shows the clip.');
    const gallery = await ctx.project.GetGallery();
    const album = await gallery.GetCurrentStillAlbum();
    const exported = await album.ExportStills([still], tmp, 'lutrep_frame', 'png');
    try { await album.DeleteStills([still]); } catch (_) {}
    if (neutralSet && prev && !/LUTrep/i.test(prev)) await setLut(ctx, 1, prev, prev); // put the user's own LUT back
    if (!exported) throw new Error('Resolve could not export the still.');
    const file = fs.readdirSync(tmp).filter((f) => /\.png$/i.test(f)).map((f) => path.join(tmp, f))[0];
    if (!file) throw new Error('Exported still not found.');
    const data = fs.readFileSync(file);
    return { ok: true, png: data.toString('base64'), clip: await ctx.item.GetName(), hadOtherLut: !!(prev && !/LUTrep/i.test(prev)) };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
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
  win.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(createWindow);
app.on('before-quit', () => { try { if (wi && wi.CleanUp) wi.CleanUp(); } catch (_) {} });
app.on('window-all-closed', () => app.quit());
