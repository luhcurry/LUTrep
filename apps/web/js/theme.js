// LUTrep theme: System (follows the computer), Light or Dark. Loaded in <head> so the page never flashes the wrong theme.
// The choice is remembered in this browser only. Inside DaVinci Resolve the panel stays dark to match Resolve.
(function () {
  const KEY = 'lutrep-theme';
  const root = document.documentElement;
  const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  const inHost = !!window.lutrepHost;
  const read = () => { try { return localStorage.getItem(KEY) || 'system'; } catch (_) { return 'system'; } };
  const save = (v) => { try { v === 'system' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, v); } catch (_) {} };
  let choice = inHost ? 'dark' : read();

  function apply() {
    const light = choice === 'light' || (choice === 'system' && media && media.matches);
    root.dataset.theme = light ? 'light' : 'dark';
    document.querySelectorAll('.theme-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === choice)));
  }
  apply();
  if (media && media.addEventListener) media.addEventListener('change', () => { if (choice === 'system') apply(); });

  const ICONS = {
    system: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="8.5" rx="1.5"/><path d="M5.5 13.75h5M8 11.25v2.5"/></svg>',
    light: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06"/></svg>',
    dark: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 9.6A5.75 5.75 0 0 1 6.4 2.5a5.75 5.75 0 1 0 7.1 7.1Z"/></svg>',
  };
  const LABELS = { system: 'Match system', light: 'Light', dark: 'Dark' };

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.theme-seg').forEach((seg) => {
      if (inHost) { seg.hidden = true; return; }
      for (const t of ['system', 'light', 'dark']) {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.theme = t; b.title = LABELS[t] + ' theme'; b.setAttribute('aria-label', LABELS[t] + ' theme');
        b.innerHTML = ICONS[t];
        b.addEventListener('click', () => { choice = t; save(t); apply(); });
        seg.appendChild(b);
      }
    });
    apply();
  });
})();
