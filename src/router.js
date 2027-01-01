/**
 * دين (Deen) — Instant Keep-Alive SPA Router
 * - Keeps all 6 bottom-nav root tabs mounted in persistent .tab-pane slots (0.3ms tab switches!)
 * - Pre-warms inactive root tabs silently in idle time so even the VERY FIRST tap is instant
 * - Pauses animations/sensors cleanly via onDeactivate() and resumes via onActivate()
 * - Enforces Parental Lock route guard & toggles body.reader-mode cleanly
 */

import { getParentalLock } from './utils/storage.js';

const routes = {};
let rootContainerEl = null;
let subpagePaneEl = null;
const tabPanes = new Map(); // path -> { pane, def, mounted, scrollY }
let activeTabPath = null;
let activeSubpageCleanup = null;
let prewarmTimers = [];

export function route(path, handlerOrDef) {
  routes[path] = handlerOrDef;
}

export function navigate(hash) {
  window.location.hash = hash;
}

export function setCleanup(fn) {
  activeSubpageCleanup = fn;
}

function matchRoute(hash) {
  const path = hash.replace(/^#/, '') || '/';

  if (routes[path]) {
    return { entry: routes[path], params: {}, path };
  }

  for (const pattern in routes) {
    const paramNames = [];
    const regexStr = pattern.replace(/:([^/]+)/g, (_, name) => {
      paramNames.push(name);
      return '([^/]+)';
    });

    const regex = new RegExp(`^${regexStr}$`);
    const match = path.match(regex);

    if (match) {
      const params = {};
      paramNames.forEach((name, i) => {
        params[name] = match[i + 1];
      });
      return { entry: routes[pattern], params, path };
    }
  }

  return { entry: routes['/'], params: {}, path: '/' };
}

function ensureSubpagePane() {
  if (!subpagePaneEl && rootContainerEl) {
    subpagePaneEl = document.createElement('div');
    subpagePaneEl.className = 'subpage-pane';
    rootContainerEl.appendChild(subpagePaneEl);
  }
  return subpagePaneEl;
}

function mountTabPane(path, def, activateNow) {
  if (!rootContainerEl || !def || typeof def.render !== 'function') return null;
  let record = tabPanes.get(path);
  if (!record) {
    const pane = document.createElement('div');
    pane.className = 'tab-pane';
    pane.dataset.tabPath = path;
    rootContainerEl.appendChild(pane);
    record = { pane, def, mounted: false, scrollY: 0 };
    tabPanes.set(path, record);
  }
  if (!record.mounted) {
    record.mounted = true;
    try {
      def.render(record.pane);
    } catch (e) {
      console.error('Tab render error:', path, e);
    }
  }
  if (activateNow) {
    record.pane.classList.add('is-active');
    if (typeof def.onActivate === 'function') {
      try {
        def.onActivate(record.pane);
      } catch (e) {
        console.error('Tab activate error:', path, e);
      }
    }
  }
  return record;
}

function deactivateCurrentView() {
  if (activeTabPath && tabPanes.has(activeTabPath)) {
    const prev = tabPanes.get(activeTabPath);
    prev.scrollY = rootContainerEl ? rootContainerEl.scrollTop || 0 : 0;
    prev.pane.classList.remove('is-active');
    if (typeof prev.def.onDeactivate === 'function') {
      try {
        prev.def.onDeactivate(prev.pane);
      } catch (e) {
        console.warn('Tab deactivate error:', e);
      }
    }
    activeTabPath = null;
  }

  if (activeSubpageCleanup) {
    try {
      activeSubpageCleanup();
    } catch (e) {
      console.warn('Route cleanup error:', e);
    }
    activeSubpageCleanup = null;
  }

  if (subpagePaneEl) {
    subpagePaneEl.classList.remove('is-active');
    if (subpagePaneEl.firstChild) {
      subpagePaneEl.innerHTML = '';
    }
  }
}

/**
 * Silently pre-mounts unvisited root tabs during idle frames (without activating timers/sensors)
 * so the VERY FIRST tap on any bottom-bar icon renders in < 1ms with zero loading!
 */
export function prewarmTabs(paths) {
  cancelPrewarm();
  if (!rootContainerEl || !Array.isArray(paths)) return;
  let delay = 25;
  for (const path of paths) {
    const def = routes[path];
    if (!def || !def.keepAlive || tabPanes.has(path)) continue;
    const id = setTimeout(() => {
      if (!rootContainerEl || tabPanes.has(path)) return;
      try {
        mountTabPane(path, def, false);
      } catch (e) {
        console.warn('Prewarm tab error:', path, e);
      }
    }, delay);
    prewarmTimers.push(id);
    delay += 65;
  }
}

function cancelPrewarm() {
  for (const id of prewarmTimers) clearTimeout(id);
  prewarmTimers = [];
}

/**
 * Tears down all cached keep-alive tab panes (called on language switch AR <-> EN).
 */
export function invalidateTabCache() {
  cancelPrewarm();
  deactivateCurrentView();
  for (const [, rec] of tabPanes) {
    try {
      if (typeof rec.def.cleanup === 'function') rec.def.cleanup();
    } catch (e) {
      console.warn('Tab cleanup error:', e);
    }
    rec.pane.remove();
  }
  tabPanes.clear();
  activeTabPath = null;
}

export function initRouter(container) {
  rootContainerEl = container;
  container.innerHTML = '';
  subpagePaneEl = null;
  ensureSubpagePane();

  function handleRoute() {
    let hash = window.location.hash || '#/';

    // Enforce active Parental Lock across ALL navigation attempts (strict boundary prevents #/quran/1 -> #/quran/10 bypass!)
    const lock = getParentalLock();
    if (lock) {
      const allowedPrefix = `#/quran/${lock.surahNumber}`;
      const allowedRe = new RegExp(`^#/quran/${lock.surahNumber}(?:/|$)`);
      if (!allowedRe.test(hash)) {
        handledHash = allowedPrefix;
        window.location.hash = allowedPrefix;
        hash = allowedPrefix;
      }
    }

    const { entry, params, path } = matchRoute(hash);
    const isReaderRoute = /^\/quran\/\d+/.test(path);

    // Same already-active keep-alive tab -> nothing to tear down!
    if (entry && entry.keepAlive && activeTabPath === path && !subpagePaneEl?.classList.contains('is-active')) {
      return;
    }

    deactivateCurrentView();
    document.body.classList.remove('fullscreen-mushaf', 'modal-open', 'ayah-menu-open');
    document.body.classList.toggle('reader-mode', isReaderRoute);

    if (entry && entry.keepAlive) {
      const rec = mountTabPane(path, entry, true);
      activeTabPath = path;
      const targetScroll = rec ? rec.scrollY || 0 : 0;
      if (rootContainerEl && rootContainerEl.scrollTop !== targetScroll) {
        rootContainerEl.scrollTo(0, targetScroll);
      }
      return;
    }

    if (typeof entry === 'function') {
      const pane = ensureSubpagePane();
      pane.classList.add('is-active');
      entry(pane, params);
      if (container.scrollTop !== 0) container.scrollTo(0, 0);
      if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
    }
  }

  let handledHash = null;
  let lastFastNavAt = 0;

  function runRouteNow(targetHash) {
    if (targetHash && window.location.hash !== targetHash) {
      handledHash = targetHash;
      window.location.hash = targetHash;
    }
    handleRoute();
  }

  // 1. Instant 0ms hardware-touch navigation on fixed bottom navbar tabs (zero click delay!)
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const tabEl = e.target.closest('.bottom-nav .nav-tab');
    if (!tabEl) return;
    const targetHash = tabEl.getAttribute('href');
    if (!targetHash) return;

    e.preventDefault();
    lastFastNavAt = performance.now();

    // 0ms immediate active icon highlight before route work
    const nav = tabEl.closest('.bottom-nav');
    if (nav) {
      nav.querySelectorAll('.nav-tab').forEach((el) => {
        el.classList.toggle('active', el === tabEl);
      });
    }

    const currentHash = window.location.hash || '#/';
    if (currentHash !== targetHash) {
      runRouteNow(targetHash);
    } else if (rootContainerEl && rootContainerEl.scrollTop > 40) {
      // Classic iOS tab bar behavior: tapping the active tab scrolls smoothly back to top
      rootContainerEl.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, { passive: false });

  // 2. Zero-delay navigation for fixed links (0ms pointerdown) & scrollable section cards/links (0ms pointerup)
  const INSTANT_LINK_SELECTOR = '.back-btn, .home-clock-prayer, .quran-continue-pill';
  let cardDownPos = null;
  let cardDownLink = null;
  let lastRouterScrollAt = 0;

  document.addEventListener('scroll', () => {
    lastRouterScrollAt = performance.now();
    cardDownLink = null;
    cardDownPos = null;
  }, { passive: true, capture: true });

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target.closest('.bottom-nav')) return;
    if (e.target.closest('.bookmark-card__delete')) return;
    const linkEl = e.target.closest('a[href^="#/"]');
    if (!linkEl) return;

    if (linkEl.matches(INSTANT_LINK_SELECTOR)) {
      const targetHash = linkEl.getAttribute('href');
      if (!targetHash || window.location.hash === targetHash) return;
      linkEl.dispatchEvent(new CustomEvent('deen:link-activate', { bubbles: true }));
      lastFastNavAt = performance.now();
      runRouteNow(targetHash);
      return;
    }

    cardDownPos = { x: e.clientX, y: e.clientY };
    cardDownLink = linkEl;
  }, { passive: true });

  document.addEventListener('pointerup', (e) => {
    if (!cardDownLink || !cardDownPos) return;
    const linkEl = cardDownLink;
    const dist = Math.hypot(e.clientX - cardDownPos.x, e.clientY - cardDownPos.y);
    cardDownLink = null;
    cardDownPos = null;
    if (dist > 24 || performance.now() - lastRouterScrollAt < 90) return;
    if (e.target.closest('.bookmark-card__delete')) return;
    const targetHash = linkEl.getAttribute('href');
    if (!targetHash || window.location.hash === targetHash) return;
    e.preventDefault();
    linkEl.dispatchEvent(new CustomEvent('deen:link-activate', { bubbles: true }));
    lastFastNavAt = performance.now();
    runRouteNow(targetHash);
  }, { passive: false });

  document.addEventListener('pointercancel', () => {
    cardDownLink = null;
    cardDownPos = null;
  }, { passive: true });

  // Suppress redundant synthetic click after fast pointer navigation
  document.addEventListener('click', (e) => {
    if (performance.now() - lastFastNavAt < 380 && e.target.closest('a[href^="#/"]')) {
      e.preventDefault();
    }
  }, true);

  window.addEventListener('hashchange', () => {
    if (handledHash && window.location.hash === handledHash) {
      handledHash = null;
      return;
    }
    handledHash = null;
    handleRoute();
  });
  handleRoute();
}
