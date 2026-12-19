function applyTheme(theme) {
  const normalized = ['oled', 'dark', 'light'].includes(theme) ? theme : 'oled';
  document.documentElement.className = normalized === 'light' ? '' : normalized;
  try { localStorage.setItem('trivia_theme', normalized); } catch { /* The theme is already applied. */ }
  return normalized;
}

function getThemeSwitchers() {
  const switchers = [];
  const primary = document.getElementById('theme-switcher');
  if (primary && typeof primary.querySelector === 'function') {
    switchers.push(primary);
  }
  if (typeof document.querySelectorAll === 'function') {
    const extras = document.querySelectorAll('[data-theme-switcher]');
    for (const el of extras) {
      if (el && typeof el.querySelector === 'function' && !switchers.includes(el)) {
        switchers.push(el);
      }
    }
  }
  return switchers;
}

function syncThemeSwitchers(switchers, theme) {
  for (const switcher of switchers) {
    const radio = switcher.querySelector(`input[value="${theme}"]`);
    if (radio) radio.checked = true;
  }
}

function initializeThemeSwitcher() {
  const switchers = getThemeSwitchers();
  if (!switchers.length) return;

  // Set the active button based on the saved theme
  let savedTheme = 'oled';
  try {
    const stored = localStorage.getItem('trivia_theme');
    if (['oled', 'dark', 'light'].includes(stored)) savedTheme = stored;
  } catch { /* Use the default theme without browser storage. */ }
  syncThemeSwitchers(switchers, savedTheme);

  for (const switcher of switchers) {
    switcher.addEventListener('change', (e) => {
      const selectedTheme = applyTheme(e.target.value);
      syncThemeSwitchers(switchers, selectedTheme);
    });
  }

  window.addEventListener('storage', (event) => {
    if (event.key === 'trivia_theme') {
      const nextTheme = applyTheme(event.newValue || 'oled');
      syncThemeSwitchers(switchers, nextTheme);
    }
  });
}

// Initialize after the DOM has loaded
document.addEventListener('DOMContentLoaded', initializeThemeSwitcher);

/** Keep the independently persisted display preference in sync across controls. */
function initializeDisplayControls() {
  const root = document.documentElement;
  const toggles = document.querySelectorAll('[data-display-tv]');
  const fullscreenButtons = document.querySelectorAll('[data-display-fullscreen]');
  const applyMode = (mode) => {
    const normalized = mode === 'tv' ? 'tv' : 'standard';
    root.dataset.displayMode = normalized;
    toggles.forEach((toggle) => { toggle.checked = normalized === 'tv'; });
    window.dispatchEvent(new Event('resize'));
  };
  let savedMode = 'standard';
  try { savedMode = localStorage.getItem('trivia_display_mode') || 'standard'; } catch { /* Storage may be unavailable. */ }
  applyMode(savedMode);
  toggles.forEach((toggle) => toggle.addEventListener('change', () => {
    const mode = toggle.checked ? 'tv' : 'standard';
    try { localStorage.setItem('trivia_display_mode', mode); } catch { /* Keep the current session usable. */ }
    applyMode(mode);
  }));
  if (fullscreenButtons.length) {
    const desktopWindow = window.__TAURI__?.window.getCurrentWindow();
    const isFullscreen = () =>
      desktopWindow ? desktopWindow.isFullscreen() : Boolean(document.fullscreenElement);
    const syncFullscreen = async () => {
      try {
        const active = await isFullscreen();
        fullscreenButtons.forEach((button) => button.setAttribute('aria-pressed', String(active)));
      } catch (error) {
        console.warn('Could not read fullscreen state:', error);
      }
    };
    fullscreenButtons.forEach((button) => {
      button.hidden = !(desktopWindow || document.fullscreenEnabled);
      button.addEventListener('click', async () => {
        try {
          const active = await isFullscreen();
          if (desktopWindow) await desktopWindow.setFullscreen(!active);
          else if (active) await document.exitFullscreen();
          else await root.requestFullscreen();
        } catch (error) {
          console.warn('Fullscreen unavailable:', error);
        }
        await syncFullscreen();
      });
    });
    if (desktopWindow) window.addEventListener('resize', syncFullscreen);
    else document.addEventListener('fullscreenchange', syncFullscreen);
    syncFullscreen();
  }
  window.addEventListener('storage', (event) => {
    if (event.key === 'trivia_display_mode') applyMode(event.newValue);
  });
}

document.addEventListener('DOMContentLoaded', initializeDisplayControls);
