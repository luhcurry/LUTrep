#!/usr/bin/env node
// Builds every LUTrep target into dist/:
//   dist/web/                         static site (GitHub Pages)
//   dist/LUTrep-Resolve-<v>.zip    DaVinci Resolve Studio plugin + installers
//   dist/LUTrep-Premiere-<v>.ccx   Premiere Pro UXP plugin (also a .zip for UXP Developer Tool)
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, chmodSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchMediapipe } from './fetch-mediapipe.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const repoUrl = process.env.GITHUB_REPOSITORY
  ? `https://github.com/${process.env.GITHUB_REPOSITORY}`
  : (pkg.repository && pkg.repository.url || '').replace(/\.git$/, '');
const dist = join(root, 'dist');
const P = (...p) => join(root, ...p);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const copy = (from, to) => cpSync(from, to, { recursive: true });
const copyCore = (jsDir) => {
  mkdirSync(jsDir, { recursive: true });
  copy(P('core', 'profiles.js'), join(jsDir, 'profiles.js'));
  copy(P('core', 'lutrep-core.js'), join(jsDir, 'lutrep-core.js'));
};
const replaceIn = (file, map) => {
  let s = readFileSync(file, 'utf8');
  for (const [k, v] of Object.entries(map)) s = s.split(k).join(v);
  writeFileSync(file, s);
};
const zip = (cwd, out, items) => {
  rmSync(out, { force: true });
  execFileSync('zip', ['-qrX', out, ...items], { cwd });
};

// ---------------------------------------------------------------- people detection (web + Resolve)
// MediaPipe's runtime and model are fetched at build time (not kept in git). Without them the build still works,
// with people detection left out; set LUTREP_REQUIRE_PEOPLE=1 (release builds do) to make that an error.
let people = null;
try { people = await fetchMediapipe(root); console.log('✓ people detection files'); } catch (e) {
  if (process.env.LUTREP_REQUIRE_PEOPLE === '1') throw new Error('people detection files: ' + e.message);
  console.warn('! people detection left out: ' + e.message);
}
const addPeople = (dir, html) => {
  if (people) { copy(people, join(dir, 'vendor', 'mediapipe')); return; }
  rmSync(join(dir, 'js', 'people.js'), { force: true });
  replaceIn(html, { '\n<script src="js/people.js"></script>': '' });
};

// ---------------------------------------------------------------- web
const web = join(dist, 'web');
copy(P('apps', 'web'), web);
copyCore(join(web, 'js'));
replaceIn(join(web, 'index.html'), { __REPO_URL__: repoUrl });
replaceIn(join(web, 'download.html'), { __REPO_URL__: repoUrl });
addPeople(web, join(web, 'index.html'));
writeFileSync(join(web, '.nojekyll'), '');
console.log('✓ web →', web);

// ---------------------------------------------------------------- Resolve
const rName = 'LUTrep-Resolve';
const rDir = join(dist, rName);
const plugin = join(rDir, 'plugin');
mkdirSync(plugin, { recursive: true });
for (const f of ['manifest.xml', 'package.json', 'main.js', 'preload.js']) copy(P('apps', 'resolve', f), join(plugin, f));
copy(P('apps', 'web', 'index.html'), join(plugin, 'index.html'));
copy(P('apps', 'web', 'css'), join(plugin, 'css'));
copy(P('apps', 'web', 'js'), join(plugin, 'js'));
copyCore(join(plugin, 'js'));
replaceIn(join(plugin, 'index.html'), { __REPO_URL__: repoUrl, '\n<script type="module" src="js/raw.js"></script>': '' }); // RAW decoding is web-only
for (const f of ['js/raw.js', 'js/download.js', 'css/download.css']) rmSync(join(plugin, f), { force: true }); // web-only files
rmSync(join(plugin, 'vendor'), { recursive: true, force: true }); // web-only (RAW decoder); people detection is added below
addPeople(plugin, join(plugin, 'index.html'));
replaceIn(join(plugin, 'manifest.xml'), { '<Version>1.0.0</Version>': `<Version>${version}</Version>` });
replaceIn(join(plugin, 'package.json'), { '"version": "1.0.0"': `"version": "${version}"` });
const inst = P('apps', 'resolve', 'installers');
for (const f of ['Install (Mac).command', 'Uninstall (Mac).command', 'Install (Windows).bat', 'Uninstall (Windows).bat']) copy(join(inst, f), join(rDir, f));
mkdirSync(join(rDir, 'scripts'), { recursive: true });
copy(join(inst, 'install-windows.ps1'), join(rDir, 'scripts', 'install-windows.ps1'));
copy(P('apps', 'resolve', 'README.md'), join(rDir, 'README.md'));
copy(P('LICENSE'), join(rDir, 'LICENSE'));
chmodSync(join(rDir, 'Install (Mac).command'), 0o755);
chmodSync(join(rDir, 'Uninstall (Mac).command'), 0o755);
zip(dist, join(dist, `${rName}-${version}.zip`), [rName]);
console.log('✓ Resolve →', `${rName}-${version}.zip`);

// ---------------------------------------------------------------- Premiere
const pName = 'LUTrep-Premiere';
const pDir = join(dist, pName);
copy(P('apps', 'premiere'), pDir);
copyCore(join(pDir, 'js'));
copy(P('LICENSE'), join(pDir, 'LICENSE'));
copy(P('THIRD_PARTY_NOTICES.md'), join(pDir, 'THIRD_PARTY_NOTICES.md'));
const manifestPath = join(pDir, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.version = version;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
const items = readdirSync(pDir);
zip(pDir, join(dist, `${pName}-${version}.ccx`), items);
zip(dist, join(dist, `${pName}-${version}.zip`), [pName]);
console.log('✓ Premiere →', `${pName}-${version}.ccx`);

if (!existsSync(join(web, 'js', 'lutrep-core.js'))) throw new Error('build incomplete');
console.log(`\nLUTrep ${version} built in dist/`);
