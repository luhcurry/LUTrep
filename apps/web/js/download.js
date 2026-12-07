// LUTrep download page: picks the right installer for this computer and shows its first-run guide.
(function () {
  const base = document.querySelector('#all a').href.replace(/LUTrep-Installer-mac\.dmg$/, ''); // …/releases/latest/download/
  const ua = navigator.userAgent || '';
  const plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  const mobile = /iPhone|iPad|Android/i.test(ua) || (/Mac/.test(plat) && navigator.maxTouchPoints > 1);
  const btn = document.getElementById('mainBtn'), note = document.getElementById('mainNote');
  let os = null;
  if (!mobile && /Mac/i.test(plat + ua)) os = 'mac';
  else if (!mobile && /Win/i.test(plat + ua)) os = 'win';

  if (os === 'mac') {
    btn.href = base + 'LUTrep-Installer-mac.dmg';
    btn.textContent = 'Download for Mac';
    note.textContent = 'Universal installer for Apple silicon and Intel Macs.';
    document.getElementById('guide-mac').hidden = false;
  } else if (os === 'win') {
    btn.href = base + 'LUTrep-Setup-Windows.exe';
    btn.textContent = 'Download for Windows';
    note.textContent = 'Installer for Windows 10 and 11.';
    document.getElementById('guide-win').hidden = false;
  } else {
    btn.href = './';
    btn.textContent = 'Open the web version';
    note.textContent = mobile ? 'The panels need a Mac or Windows computer, but the web version works on this device.'
                              : 'Pick an installer below, or use the web version in your browser.';
    document.getElementById('guide-mac').hidden = false;
    document.getElementById('guide-win').hidden = false;
  }
  // after the download starts, keep the guide in view
  btn.addEventListener('click', () => {
    const g = document.getElementById(os === 'win' ? 'guide-win' : 'guide-mac');
    if (os) setTimeout(() => g.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  });

  // show the latest version number (optional; the page works without it)
  const repo = base.match(/github\.com\/([^/]+\/[^/]+)\//);
  if (repo) fetch('https://api.github.com/repos/' + repo[1] + '/releases/latest')
    .then(r => r.ok ? r.json() : null)
    .then(j => { if (j && j.tag_name) document.getElementById('verNote').textContent = 'Latest version: ' + j.tag_name.replace(/^v/, '') + '.'; })
    .catch(() => {});
})();
