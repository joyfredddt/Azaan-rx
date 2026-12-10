const STORAGE_KEYS = {
  favorites: 'azaan_ug_favorites_v1',
  recent: 'azaan_ug_recent_v1',
  cloak: 'azaan_ug_cloak_v1',
};

const CLOAK_TITLES = {
  default: "Azaan's rx",
  docs: 'Untitled document - Google Docs',
  drive: 'My Drive - Google Drive',
  classroom: 'Classes',
  wikipedia: 'Wikipedia',
};

const state = {
  games: [],
  loaded: false,
  loadError: null,
  view: 'all', // 'all' | 'favorites' | 'recent'
  search: '',
  category: 'All',
  sort: 'default',
  favorites: new Set(),
  recent: [],
  activeGame: null,
  cssFullscreen: false,
};

const dom = {
  brandLink: document.getElementById('brandLink'),
  navLinks: Array.from(document.querySelectorAll('.nav-link')),
  randomGameBtn: document.getElementById('randomGameBtn'),
  libraryView: document.getElementById('libraryView'),
  playerView: document.getElementById('playerView'),
  viewHeading: document.getElementById('viewHeading'),
  viewSubtitle: document.getElementById('viewSubtitle'),
  catalogSummary: document.getElementById('catalogSummary'),
  catalogToolbar: document.getElementById('catalogToolbar'),
  searchInput: document.getElementById('searchInput'),
  categoryTabs: document.getElementById('categoryTabs'),
  sortSelect: document.getElementById('sortSelect'),
  catalogBody: document.getElementById('catalogBody'),

  // Player
  backToLibraryBtn: document.getElementById('backToLibraryBtn'),
  playerTitle: document.getElementById('playerTitle'),
  playerCategory: document.getElementById('playerCategory'),
  playerFavoriteBtn: document.getElementById('playerFavoriteBtn'),
  playerReloadBtn: document.getElementById('playerReloadBtn'),
  playerFullscreenBtn: document.getElementById('playerFullscreenBtn'),
  exitCssFullscreenBtn: document.getElementById('exitCssFullscreenBtn'),
  playerStage: document.getElementById('playerStage'),
  iframeWrap: document.getElementById('iframeWrap'),
  playerDescription: document.getElementById('playerDescription'),

  // Footer & Toast
  cloakSelect: document.getElementById('cloakSelect'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;

function showToast(message) {
  if (!dom.toast) return;
  dom.toast.textContent = message;
  dom.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    dom.toast.hidden = true;
  }, 2400);
}

function loadPreferences() {
  try {
    const savedFavs = JSON.parse(localStorage.getItem(STORAGE_KEYS.favorites) || '[]');
    if (Array.isArray(savedFavs)) {
      state.favorites = new Set(savedFavs.map(String));
    }
  } catch {
    state.favorites = new Set();
  }

  try {
    const savedRecent = JSON.parse(localStorage.getItem(STORAGE_KEYS.recent) || '[]');
    if (Array.isArray(savedRecent)) {
      state.recent = savedRecent.map(String);
    }
  } catch {
    state.recent = [];
  }

  try {
    const savedCloak = localStorage.getItem(STORAGE_KEYS.cloak) || 'default';
    if (CLOAK_TITLES[savedCloak]) {
      dom.cloakSelect.value = savedCloak;
      document.title = CLOAK_TITLES[savedCloak];
    }
  } catch {
    // Ignore storage errors
  }
}

function saveFavorites() {
  try {
    localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify([...state.favorites]));
  } catch {
    // Ignore storage errors
  }
}

function recordRecent(gameId) {
  if (!gameId) return;
  state.recent = [gameId, ...state.recent.filter((id) => id !== gameId)].slice(0, 24);
  try {
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(state.recent));
  } catch {
    // Ignore storage errors
  }
}

function slugify(text) {
  return (
    String(text || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'untitled-game'
  );
}

function extractIframeData(rawInput) {
  if (typeof rawInput !== 'string') return { src: '', sandbox: '', allow: '' };
  const trimmed = rawInput.trim();
  if (!trimmed) return { src: '', sandbox: '', allow: '' };

  if (trimmed.toLowerCase().includes('<iframe')) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, 'text/html');
    const iframeEl = doc.querySelector('iframe');
    const srcAttr = iframeEl ? iframeEl.getAttribute('src') : '';
    const sandboxAttr = iframeEl ? iframeEl.getAttribute('sandbox') : '';
    const allowAttr = iframeEl ? iframeEl.getAttribute('allow') : '';
    return {
      src: sanitizeEmbedUrl(srcAttr || ''),
      sandbox: sandboxAttr ? sandboxAttr.trim() : '',
      allow: allowAttr ? allowAttr.trim() : '',
    };
  }

  return {
    src: sanitizeEmbedUrl(trimmed),
    sandbox: '',
    allow: '',
  };
}

function sanitizeEmbedUrl(url) {
  const value = String(url || '').trim();
  if (!value) return '';

  if (value.startsWith('/') && !value.startsWith('//')) {
    return value;
  }

  try {
    const parsed = new URL(value, window.location.origin);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return value;
    }
  } catch {
    return '';
  }

  return '';
}

function sanitizeImageUrl(url) {
  const clean = sanitizeEmbedUrl(url);
  if (!clean) return '';

  try {
    const parsed = new URL(clean, window.location.origin);
    if (
      parsed.hostname.includes('google.') &&
      parsed.pathname === '/imgres' &&
      parsed.searchParams.get('imgurl')
    ) {
      return sanitizeEmbedUrl(parsed.searchParams.get('imgurl'));
    }
  } catch {
    return clean;
  }

  return clean;
}

function normalizeGamesPayload(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.games)
      ? payload.games
      : [];

  const normalized = [];
  const usedIds = new Set();

  list.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const title = String(item.title || item.name || '').trim();
    const rawFrame = item.iframe || item.iframeUrl || item.src || item.url || '';
    const {
      src: iframeSrc,
      sandbox: parsedSandbox,
      allow: parsedAllow,
    } = extractIframeData(rawFrame);

    if (!title || !iframeSrc) return;

    let id = String(item.id || slugify(title) || `game-${index + 1}`);
    if (usedIds.has(id)) {
      id = `${id}-${index + 1}`;
    }
    usedIds.add(id);

    const sandbox =
      typeof item.sandbox === 'string' && item.sandbox.trim()
        ? item.sandbox.trim()
        : parsedSandbox;

    const allow =
      typeof item.allow === 'string' && item.allow.trim()
        ? item.allow.trim()
        : parsedAllow;

    normalized.push({
      id,
      title,
      category: String(item.category || item.genre || 'Arcade').trim() || 'Arcade',
      description: String(item.description || '').trim(),
      iframeSrc,
      sandbox,
      allow,
      thumbnail: sanitizeImageUrl(item.thumbnail || item.image || item.cover || ''),
    });
  });

  return normalized;
}

async function fetchGamesCatalog() {
  state.loadError = null;
  const candidates = [
    new URL('../catalog.json', import.meta.url).href,
    './catalog.json',
    'catalog.json',
    '/catalog.json',
    './public/catalog.json',
  ];
  const uniqueCandidates = [...new Set(candidates)];

  let lastStatus = 0;
  try {
    for (const url of uniqueCandidates) {
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (response.ok) {
          const data = await response.json();
          state.games = normalizeGamesPayload(data);
          state.loaded = true;
          render();
          return;
        }
        lastStatus = response.status;
      } catch {
        // Try next candidate URL
      }
    }
    throw new Error(
      lastStatus
        ? `Could not load catalog.json (HTTP ${lastStatus})`
        : 'Could not load catalog.json'
    );
  } catch (err) {
    state.games = [];
    state.loaded = true;
    state.loadError = err instanceof Error ? err.message : 'Unable to read catalog.json';
  }
  render();
}

function getFilteredGames() {
  let list = [...state.games];

  if (state.view === 'favorites') {
    list = list.filter((g) => state.favorites.has(g.id));
  } else if (state.view === 'recent') {
    const byId = new Map(list.map((g) => [g.id, g]));
    list = state.recent.map((id) => byId.get(id)).filter(Boolean);
  }

  if (state.category !== 'All') {
    list = list.filter((g) => g.category.toLowerCase() === state.category.toLowerCase());
  }

  const q = state.search.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q)
    );
  }

  if (state.sort === 'az') {
    list.sort((a, b) => a.title.localeCompare(b.title));
  } else if (state.sort === 'za') {
    list.sort((a, b) => b.title.localeCompare(a.title));
  } else if (state.sort === 'favorites') {
    list.sort((a, b) => {
      const aFav = state.favorites.has(a.id) ? 0 : 1;
      const bFav = state.favorites.has(b.id) ? 0 : 1;
      return aFav - bFav;
    });
  }

  return list;
}

function renderCategoryTabs() {
  const categories = ['All', ...new Set(state.games.map((g) => g.category))];
  if (!categories.includes(state.category)) {
    state.category = 'All';
  }

  dom.categoryTabs.innerHTML = '';
  categories.forEach((cat) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `category-tab${state.category === cat ? ' is-active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(state.category === cat));
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      state.category = cat;
      renderLibrary();
    });
    dom.categoryTabs.appendChild(btn);
  });
}

function buildFallbackThumb(game) {
  const wrap = document.createElement('div');
  wrap.className = 'card-thumb-fallback';

  const initials = game.title
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] || '')
    .join('')
    .toUpperCase();

  const mono = document.createElement('span');
  mono.className = 'card-thumb-monogram';
  mono.textContent = initials || 'G';

  wrap.appendChild(mono);
  return wrap;
}

function createGameCard(game) {
  const card = document.createElement('article');
  card.className = 'game-card';

  const thumbBtn = document.createElement('button');
  thumbBtn.type = 'button';
  thumbBtn.className = 'card-thumb-btn';
  thumbBtn.setAttribute('aria-label', `Play ${game.title}`);
  thumbBtn.addEventListener('click', () => launchGame(game));

  if (game.thumbnail) {
    const img = document.createElement('img');
    img.className = 'card-thumb-img';
    img.src = game.thumbnail;
    img.alt = `${game.title} cover`;
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      img.replaceWith(buildFallbackThumb(game));
    });
    thumbBtn.appendChild(img);
  } else {
    thumbBtn.appendChild(buildFallbackThumb(game));
  }

  const overlay = document.createElement('div');
  overlay.className = 'card-thumb-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.innerHTML = `<span class="card-play-badge">Play</span>`;
  thumbBtn.appendChild(overlay);

  const body = document.createElement('div');
  body.className = 'card-body';

  const topRow = document.createElement('div');
  topRow.className = 'card-top-row';

  const titleBtn = document.createElement('button');
  titleBtn.type = 'button';
  titleBtn.className = 'card-title-btn';
  titleBtn.textContent = game.title;
  titleBtn.addEventListener('click', () => launchGame(game));

  const isFav = state.favorites.has(game.id);
  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = `card-fav-btn${isFav ? ' is-favorited' : ''}`;
  favBtn.setAttribute(
    'aria-label',
    isFav ? `Remove ${game.title} from favorites` : `Favorite ${game.title}`
  );
  favBtn.setAttribute('aria-pressed', String(isFav));
  favBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${
    isFav ? 'currentColor' : 'none'
  }" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`;
  favBtn.addEventListener('click', () => toggleFavorite(game.id));

  topRow.append(titleBtn, favBtn);

  const meta = document.createElement('div');
  meta.className = 'card-meta';
  const catSpan = document.createElement('span');
  catSpan.textContent = game.category;
  const sepSpan = document.createElement('span');
  sepSpan.setAttribute('aria-hidden', 'true');
  sepSpan.textContent = '·';
  const playSpan = document.createElement('span');
  playSpan.textContent = 'Iframe';
  meta.append(catSpan, sepSpan, playSpan);

  body.append(topRow, meta);

  if (game.description) {
    const desc = document.createElement('p');
    desc.className = 'card-desc';
    desc.textContent = game.description;
    body.appendChild(desc);
  }

  card.append(thumbBtn, body);
  return card;
}

function renderQuietNotice(message, actionLabel, onAction) {
  const wrap = document.createElement('div');
  wrap.className = 'quiet-notice';

  const p = document.createElement('p');
  p.className = 'quiet-notice-text';
  p.textContent = message;
  wrap.appendChild(p);

  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    btn.textContent = actionLabel;
    btn.addEventListener('click', onAction);
    wrap.appendChild(btn);
  }

  return wrap;
}

function renderLibrary() {
  const viewMeta = {
    all: {
      heading: 'Game Library',
      subtitle: 'Browse and launch games loaded directly from your JSON iframe catalog.',
    },
    favorites: {
      heading: 'Favorite Games',
      subtitle: 'Quick access to games you bookmarked on this device.',
    },
    recent: {
      heading: 'Recently Played',
      subtitle: 'Jump back into games you opened earlier.',
    },
  };

  const currentMeta = viewMeta[state.view] || viewMeta.all;
  dom.viewHeading.textContent = currentMeta.heading;
  dom.viewSubtitle.textContent = currentMeta.subtitle;

  const hasGames = state.games.length > 0;
  dom.randomGameBtn.disabled = !hasGames;

  renderCategoryTabs();

  const filtered = getFilteredGames();
  const countLabel = `${filtered.length} ${filtered.length === 1 ? 'game' : 'games'}`;
  dom.catalogSummary.textContent = countLabel;

  dom.catalogBody.innerHTML = '';

  if (state.loadError) {
    dom.catalogBody.appendChild(
      renderQuietNotice(state.loadError, 'Retry', fetchGamesCatalog)
    );
    return;
  }

  if (!hasGames) {
    const emptyCanvas = document.createElement('div');
    emptyCanvas.className = 'empty-grid-canvas';
    dom.catalogBody.appendChild(emptyCanvas);
    return;
  }

  if (filtered.length === 0) {
    if (state.view === 'favorites') {
      dom.catalogBody.appendChild(
        renderQuietNotice(
          'No favorite games saved on this device yet.',
          'Browse All Games',
          () => setView('all')
        )
      );
    } else if (state.view === 'recent') {
      dom.catalogBody.appendChild(
        renderQuietNotice(
          'No recently played games yet.',
          'Browse All Games',
          () => setView('all')
        )
      );
    } else {
      dom.catalogBody.appendChild(
        renderQuietNotice('No games match your current search or filter.', 'Reset Filters', () => {
          state.search = '';
          state.category = 'All';
          dom.searchInput.value = '';
          renderLibrary();
        })
      );
    }
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'games-grid';
  filtered.forEach((game) => {
    grid.appendChild(createGameCard(game));
  });
  dom.catalogBody.appendChild(grid);
}

function renderPlayer() {
  const game = state.activeGame;
  if (!game) return;

  dom.playerTitle.textContent = game.title;
  dom.playerCategory.textContent = game.category;

  const isFav = state.favorites.has(game.id);
  dom.playerFavoriteBtn.classList.toggle('is-favorited', isFav);
  dom.playerFavoriteBtn.textContent = isFav ? 'Favorited' : 'Favorite';

  if (game.description) {
    dom.playerDescription.textContent = game.description;
    dom.playerDescription.hidden = false;
  } else {
    dom.playerDescription.hidden = true;
  }

  syncFullscreenUI();

  mountIframe(game.iframeSrc, game.title, game.sandbox, game.allow);
}

function mountIframe(src, title, sandbox = '', allow = '') {
  dom.iframeWrap.innerHTML = '';
  const iframe = document.createElement('iframe');
  iframe.className = 'game-iframe';
  iframe.src = src;
  iframe.title = `${title} game frame`;
  if (sandbox) {
    iframe.setAttribute('sandbox', sandbox);
  }
  const allowList = allow || 'autoplay; fullscreen *; gamepad; clipboard-write';
  iframe.allow = allowList.includes('fullscreen') ? allowList : `${allowList}; fullscreen *`;
  iframe.allowFullscreen = true;
  iframe.setAttribute('allowfullscreen', '');
  iframe.setAttribute('webkitallowfullscreen', '');
  iframe.referrerPolicy = 'no-referrer';
  dom.iframeWrap.appendChild(iframe);
}

function isNativeFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function setCssFullscreen(enabled) {
  state.cssFullscreen = Boolean(enabled);
  dom.playerStage.classList.toggle('is-css-fullscreen', state.cssFullscreen);
  dom.exitCssFullscreenBtn.hidden = !state.cssFullscreen;
  document.body.style.overflow = state.cssFullscreen ? 'hidden' : '';
  syncFullscreenUI();
}

function syncFullscreenUI() {
  const active = isNativeFullscreen() || state.cssFullscreen;
  dom.playerFullscreenBtn.textContent = active ? 'Exit Fullscreen' : 'Fullscreen';
}

async function enterFullscreen() {
  const iframe = dom.iframeWrap.querySelector('iframe');
  const candidates = [iframe, dom.playerStage].filter(Boolean);

  for (const el of candidates) {
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (typeof req === 'function') {
      try {
        await req.call(el);
        if (iframe && typeof iframe.focus === 'function') {
          iframe.focus();
        }
        syncFullscreenUI();
        return;
      } catch {
        // Try next candidate or CSS fallback
      }
    }
  }

  setCssFullscreen(true);
  if (iframe && typeof iframe.focus === 'function') {
    iframe.focus();
  }
}

async function exitAnyFullscreen() {
  if (isNativeFullscreen()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (typeof exit === 'function') {
      try {
        await exit.call(document);
      } catch {
        // Ignore
      }
    }
  }
  if (state.cssFullscreen) {
    setCssFullscreen(false);
  }
  syncFullscreenUI();
}

function launchGame(game) {
  state.activeGame = game;
  setCssFullscreen(false);
  recordRecent(game.id);
  render();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function closePlayer() {
  exitAnyFullscreen();
  state.activeGame = null;
  dom.iframeWrap.innerHTML = '';
  render();
}

function toggleFavorite(gameId) {
  if (!gameId) return;
  if (state.favorites.has(gameId)) {
    state.favorites.delete(gameId);
  } else {
    state.favorites.add(gameId);
  }
  saveFavorites();

  if (state.activeGame && state.activeGame.id === gameId) {
    const isFav = state.favorites.has(gameId);
    dom.playerFavoriteBtn.classList.toggle('is-favorited', isFav);
    dom.playerFavoriteBtn.textContent = isFav ? 'Favorited' : 'Favorite';
  } else {
    renderLibrary();
  }
}

function setView(viewName) {
  exitAnyFullscreen();
  state.activeGame = null;
  dom.iframeWrap.innerHTML = '';
  state.view = viewName;
  render();
}

function render() {
  dom.randomGameBtn.disabled = state.games.length === 0;

  dom.navLinks.forEach((btn) => {
    const active = !state.activeGame && btn.dataset.view === state.view;
    btn.classList.toggle('is-active', active);
  });

  if (state.activeGame) {
    dom.libraryView.hidden = true;
    dom.playerView.hidden = false;
    renderPlayer();
    return;
  }

  dom.playerView.hidden = true;
  dom.libraryView.hidden = false;
  renderLibrary();
}

function bindEvents() {
  dom.brandLink.addEventListener('click', (e) => {
    e.preventDefault();
    setView('all');
  });

  dom.navLinks.forEach((btn) => {
    btn.addEventListener('click', () => {
      setView(btn.dataset.view || 'all');
    });
  });

  dom.randomGameBtn.addEventListener('click', () => {
    if (state.games.length === 0) return;
    const randomIndex = Math.floor(Math.random() * state.games.length);
    launchGame(state.games[randomIndex]);
  });

  dom.searchInput.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderLibrary();
  });

  dom.sortSelect.addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderLibrary();
  });

  dom.backToLibraryBtn.addEventListener('click', closePlayer);

  dom.playerFavoriteBtn.addEventListener('click', () => {
    if (state.activeGame) {
      toggleFavorite(state.activeGame.id);
    }
  });

  dom.playerReloadBtn.addEventListener('click', () => {
    if (state.activeGame) {
      mountIframe(
        state.activeGame.iframeSrc,
        state.activeGame.title,
        state.activeGame.sandbox,
        state.activeGame.allow
      );
      showToast('Game frame reloaded');
    }
  });

  dom.playerFullscreenBtn.addEventListener('click', () => {
    if (isNativeFullscreen() || state.cssFullscreen) {
      exitAnyFullscreen();
    } else {
      enterFullscreen();
    }
  });

  dom.exitCssFullscreenBtn.addEventListener('click', () => {
    exitAnyFullscreen();
  });

  document.addEventListener('fullscreenchange', syncFullscreenUI);
  document.addEventListener('webkitfullscreenchange', syncFullscreenUI);

  dom.cloakSelect.addEventListener('change', (e) => {
    const key = e.target.value;
    const title = CLOAK_TITLES[key] || CLOAK_TITLES.default;
    document.title = title;
    try {
      localStorage.setItem(STORAGE_KEYS.cloak, key);
    } catch {
      // Ignore storage errors
    }
    showToast(`Tab title set to "${title}"`);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== dom.searchInput) {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (
        tag !== 'INPUT' &&
        tag !== 'TEXTAREA' &&
        tag !== 'SELECT' &&
        !state.activeGame
      ) {
        e.preventDefault();
        dom.searchInput.focus();
      }
    } else if (e.key === 'Escape' && state.activeGame && !isNativeFullscreen()) {
      if (state.cssFullscreen) {
        setCssFullscreen(false);
      } else {
        closePlayer();
      }
    }
  });
}

loadPreferences();
bindEvents();
fetchGamesCatalog();
