const CACHE_NAME = 'trivia-board-game-v31';
const DATABASES_URL = new URL('./databases/', self.registration.scope);
const CATALOG_PATH = './databases/list.json';
const CATALOG_URL = new URL(CATALOG_PATH, self.registration.scope);
const isTriviaCache = (name) => /^trivia-board-game-v\d+$/.test(name);

// Assets to precache on service worker install
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './generator.html',
  './style.css',
  './generator-legacy.css',
  './presentation-rework.css',
  './board-rework.css',
  './reading-rework.css',
  './tv-rework.css',
  './manifest.json',
  './js/theme.js',
  './js/theme-preload.js',
  './js/generator.js',
  './js/trivia/question-records.js',
  './prompts.json',
  './js/trivia/answer-options.js',
  './js/trivia/board.js',
  './js/trivia/category-selection.js',
  './js/trivia/client-adapter.js',
  './js/trivia/config.js',
  './js/trivia/dom.js',
  './js/trivia/error-bus.js',
  './js/trivia/explanations.js',
  './js/trivia/game-api.js',
  './js/trivia/game-flow.js',
  './js/trivia/input-controls.js',
  './js/trivia/main.js',
  './js/trivia/reading-cards.js',
  './js/trivia/state.js',
  './js/trivia/store.js',
  './js/trivia/ui-board.js',
  './js/trivia/ui-events.js',
  './js/trivia/ui-handlers.js',
  './js/trivia/ui-history.js',
  './js/trivia/ui-menu.js',
  './js/trivia/ui-modals.js',
  './js/trivia/ui-notifications.js',
  './js/trivia/ui-setup.js',
  './js/trivia/ui-state.js',
  './js/trivia/ui.js',
  './js/trivia/utils.js',
  './js/trivia/services/api-service.js',
  './js/trivia/services/persistence-service.js',
  './icons/icon-192.png',
  './icons/icon-512.png',

  // CDN scripts & styles
  'https://cdn.tailwindcss.com',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
];

// Install Event - cache all app shell assets and dynamically precache all question databases
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        console.log('[Service Worker] Precaching app shell...');
        const localAssets = PRECACHE_ASSETS.filter((asset) => !asset.startsWith('https://'));
        const optionalRemoteAssets = PRECACHE_ASSETS.filter((asset) =>
          asset.startsWith('https://')
        );
        await cache.addAll(localAssets.map((asset) => new Request(
          new URL(asset, self.registration.scope), { cache: 'reload' }
        )));

        // Remote CDN availability should not prevent the local game shell from installing.
        await Promise.allSettled(
          optionalRemoteAssets.map(async (asset) => {
            try {
              await cache.add(asset);
            } catch (err) {
              console.warn(`[Service Worker] Optional remote asset was not cached: ${asset}`, err);
            }
          })
        );

        // Dynamically fetch databases/list.json and cache all database categories for offline play
        try {
          console.log('[Service Worker] Fetching databases/list.json for dynamic precaching...');
          const previousCaches = (await caches.keys()).filter(isTriviaCache).reverse();
          const catalog = await precacheDatabase(cache, previousCaches, CATALOG_PATH, readCatalog);
          if (catalog) {
            const categoryUrls = catalog.map((item) => './' + item.path);
            console.log(
              `[Service Worker] Found ${categoryUrls.length} database categories to precache.`
            );

            // Cache them in batches of 15 to avoid network/socket congestion
            const batchSize = 15;
            for (let i = 0; i < categoryUrls.length; i += batchSize) {
              const batch = categoryUrls.slice(i, i + batchSize);
              await Promise.all(
                batch.map(async (url) => {
                  try {
                    const cached = await precacheDatabase(cache, previousCaches, url, isQuestionPack);
                    if (!cached) console.warn(`[Service Worker] Failed to cache category: ${url}`);
                  } catch (err) {
                    console.error(`[Service Worker] Error caching category ${url}:`, err);
                  }
                })
              );
            }
            console.log('[Service Worker] Finished dynamic database precaching.');
          }
        } catch (err) {
          console.error('[Service Worker] Failed to load database list for dynamic caching:', err);
        }
      })
      .then(() => self.skipWaiting())
  );
});

// Activate Event - clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME && isTriviaCache(cacheName)) {
              console.log('[Service Worker] Deleting old cache:', cacheName);
              return caches.delete(cacheName);
            }
          })
        );
      })
      .then(() => self.clients.claim())
  );
});

async function precacheDatabase(cache, previousCaches, path, validate) {
  const check = async (response) => {
    try {
      return response?.ok ? await validate(response) : null;
    } catch {
      return null;
    }
  };
  // Keep the last valid data when the server is temporarily serving a broken deployment.
  const response = await fetch(path, { cache: 'no-cache' }).catch(() => null);
  const fresh = await check(response);
  if (fresh) {
    await cache.put(path, response);
    return fresh;
  }
  for (const cacheName of previousCaches) {
    const cached = await caches.match(path, { cacheName });
    const valid = await check(cached);
    if (valid) {
      await cache.put(path, cached);
      return valid;
    }
  }
  return null;
}

async function cacheDatabaseResponse(key, response) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, response.clone());
  } catch (error) {
    console.warn('[Service Worker] Could not cache database response:', error);
  }
}

async function readCatalog(response) {
  const catalog = await response.clone().json();
  if (!Array.isArray(catalog) || !catalog.every((entry) =>
    typeof entry?.path === 'string' && /^databases\/(?:categories\/)?[^/\\]+\.json$/.test(entry.path)
  )) throw new Error('Invalid question catalog');
  return catalog;
}

async function isQuestionPack(response) {
  try {
    const pack = await response.clone().json();
    const isText = (value) => typeof value === 'string' && Boolean(value.trim());
    const isAnswer = (value) => isText(value) || Number.isFinite(value);
    return typeof pack?.name === 'string' && Boolean(pack.name.trim()) &&
      Array.isArray(pack.questions) && pack.questions.length > 0 &&
      pack.questions.every((item) => isText(item?.question) && isAnswer(item.answer) &&
        (item.options == null || (
          Array.isArray(item.options) && item.options.length !== 1 &&
          item.options.slice(0, 4).every(isAnswer)
        )));
  } catch {
    return false;
  }
}

async function fetchCatalog(request) {
  let response;
  let failure;
  try {
    response = await fetch(request, { cache: 'no-cache' });
    if (response.ok) {
      await readCatalog(response);
      await cacheDatabaseResponse(CATALOG_PATH, response);
      return response;
    }
  } catch (error) {
    failure = error;
  }

  const cached = await caches.match(CATALOG_PATH, { cacheName: CACHE_NAME });
  if (cached) return cached;
  if (failure) throw failure;
  return response;
}

// Fetch Event - intercept requests and serve from cache or network
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Bypass cache for API calls (LM Studio, OpenRouter, OpenAI, etc.)
  if (
    url.hostname.includes('openrouter.ai') ||
    url.hostname.includes('openai.com') ||
    url.pathname.includes('/v1/') ||
    event.request.method !== 'GET'
  ) {
    return; // Let the browser fetch from network directly
  }

  // The catalog must see new packs even when the worker and its cache version are unchanged.
  if (url.origin === CATALOG_URL.origin && url.pathname === CATALOG_URL.pathname) {
    event.respondWith(fetchCatalog(event.request));
    return;
  }

  // Serve cached packs immediately and keep the worker alive until refresh completes.
  if (
    url.origin === DATABASES_URL.origin &&
    url.pathname.startsWith(DATABASES_URL.pathname) &&
    url.pathname.endsWith('.json')
  ) {
    const update = fetch(event.request, { cache: 'no-cache' }).then(async (response) => {
      if (response.ok) {
        if (!(await isQuestionPack(response))) return Response.error();
        await cacheDatabaseResponse(event.request, response);
      }
      return response;
    });
    event.waitUntil(update.catch(() => {}));
    event.respondWith(
      caches.match(event.request, { cacheName: CACHE_NAME }).then((cached) => cached || update)
    );
    return;
  }

  // Strategy for Google Font files (fonts.gstatic.com): Cache First
  if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => {
        return cache.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          return fetch(event.request).then((networkResponse) => {
            cache.put(event.request, networkResponse.clone());
            return networkResponse;
          });
        });
      })
    );
    return;
  }

  // Strategy for other requests: Cache First falling back to Network
  event.respondWith(
    caches.match(event.request, { cacheName: CACHE_NAME }).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).catch((err) => {
        // Fallback for navigation requests (HTML pages)
        if (event.request.mode === 'navigate') {
          return caches.match('./index.html', { cacheName: CACHE_NAME });
        }
        throw err;
      });
    })
  );
});
