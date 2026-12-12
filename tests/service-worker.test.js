import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const swSource = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const appBaseUrl = 'https://trivia.test/app/';
const questions = [{ question: 'What is 2 + 2?', answer: '4' }];
const packBody = (name) => JSON.stringify({ name, questions });

function response(body, status = 200) {
  return {
    body,
    status,
    ok: status >= 200 && status < 300,
    clone() { return response(body, status); },
    async json() { return JSON.parse(body); },
  };
}

function cacheKey(request) {
  const value = typeof request === 'string' ? request : request.url;
  return new URL(value, appBaseUrl).href;
}

function createServiceWorker({ offline = false } = {}) {
  const listeners = new Map();
  const cacheData = new Map();
  const requests = [];
  const requestOptions = new Map();
  const cacheNames = [];
  const servedFiles = new Map([
    [cacheKey('./databases/list.json'), response(JSON.stringify([{ path: 'databases/categories/general_pl.json' }]))],
    [cacheKey('./databases/categories/general_pl.json'), response(packBody('offline fixture'))],
  ]);
  let isOffline = offline;
  const cacheStorage = {
    async open(name) {
      if (!cacheData.has(name)) cacheData.set(name, new Map());
      if (!cacheNames.includes(name)) cacheNames.push(name);
      const entries = cacheData.get(name);
      return {
        async addAll(assets) {
          const missing = assets.filter((asset) => {
            const localPath = join(projectRoot, asset.url.slice(appBaseUrl.length));
            return !existsSync(localPath);
          });
          if (missing.length) throw new Error(`Missing local precache files: ${missing.join(', ')}`);
          assets.forEach((asset) => entries.set(
            cacheKey(asset), response(`cached:./${asset.url.slice(appBaseUrl.length)}`)
          ));
        },
        async add(asset) {
          const fetched = await fakeFetch(asset);
          if (!fetched.ok) throw new Error(`Unable to cache ${asset}`);
          entries.set(cacheKey(asset), fetched.clone());
        },
        async match(request) { return entries.get(cacheKey(request)); },
        async put(request, value) { entries.set(cacheKey(request), value); },
      };
    },
    async match(request, { cacheName } = {}) {
      if (cacheName) return cacheData.get(cacheName)?.get(cacheKey(request));
      for (const entries of cacheData.values()) {
        const found = entries.get(cacheKey(request));
        if (found) return found;
      }
      return undefined;
    },
    async keys() { return [...cacheData.keys()]; },
    async delete(name) { return cacheData.delete(name); },
  };
  async function fakeFetch(request, options) {
    const rawUrl = typeof request === 'string' ? request : request.url;
    requests.push(rawUrl);
    requestOptions.set(rawUrl, options);
    if (isOffline) throw new Error('offline');
    const key = cacheKey(request);
    if (!key.startsWith(appBaseUrl)) throw new Error('remote CDN unavailable in test');
    const served = servedFiles.get(key);
    if (served) return served.clone();
    return response(`network:${rawUrl}`);
  }

  const serviceWorker = {
    registration: { scope: appBaseUrl },
    clients: { claim: vi.fn(async () => {}) },
    skipWaiting: vi.fn(async () => {}),
    addEventListener(type, listener) { listeners.set(type, listener); },
  };
  runInNewContext(swSource, {
    self: serviceWorker,
    caches: cacheStorage,
    fetch: fakeFetch,
    URL,
    Request,
    Response,
    console: { log() {}, warn() {}, error() {} },
  });

  return {
    cacheData,
    cacheNames,
    cacheStorage,
    fakeFetch,
    listeners,
    requests,
    requestOptions,
    serviceWorker,
    setOffline(value) { isOffline = value; },
    serve(path, body, status) { servedFiles.set(cacheKey(path), response(body, status)); },
  };
}

async function install(app) {
  let installPromise;
  app.listeners.get('install')({ waitUntil(promise) { installPromise = promise; } });
  await installPromise;
}

async function activate(app) {
  let activationPromise;
  app.listeners.get('activate')({ waitUntil(promise) { activationPromise = promise; } });
  await activationPromise;
}

async function request(app, { path, mode = 'same-origin', method = 'GET' }) {
  let responsePromise;
  let backgroundWork;
  app.listeners.get('fetch')({
    request: { url: new URL(path, appBaseUrl).href, mode, method },
    respondWith(promise) { responsePromise = promise; },
    waitUntil(promise) { backgroundWork = promise; },
  });
  const received = await responsePromise;
  await backgroundWork;
  return received;
}

describe('service worker lifecycle and offline requests', () => {
  it('installs local app assets, tolerates unavailable CDNs, and caches listed categories', async () => {
    const app = createServiceWorker();
    await install(app);

    const [activeCacheName] = await app.cacheStorage.keys();
    expect(activeCacheName).toMatch(/^trivia-board-game-v\d+$/);
    const activeCache = app.cacheData.get(activeCacheName);
    const cachedPaths = [...activeCache.keys()].map((key) => new URL(key).pathname);
    for (const path of [
      '/app/index.html',
      '/app/style.css',
      '/app/presentation-rework.css',
      '/app/board-rework.css',
      '/app/reading-rework.css',
      '/app/tv-rework.css',
      '/app/js/theme.js',
      '/app/js/trivia/reading-cards.js',
      '/app/databases/categories/general_pl.json',
    ]) {
      expect(cachedPaths).toContain(path);
    }
    expect(app.serviceWorker.skipWaiting).toHaveBeenCalledOnce();
    expect(app.requests).toContain('./databases/categories/general_pl.json');
    expect(app.requests.some((url) => url.startsWith('https://'))).toBe(true);
  });

  it('claims clients and only removes older Trivia caches on activation', async () => {
    const app = createServiceWorker();
    app.cacheData.set('trivia-board-game-v18', new Map());
    app.cacheData.set('unrelated-old-cache', new Map());
    await install(app);
    const activeCacheName = (await app.cacheStorage.keys()).find((name) =>
      /^trivia-board-game-v\d+$/.test(name) && name !== 'trivia-board-game-v18'
    );
    await activate(app);

    expect(await app.cacheStorage.keys()).toEqual(['unrelated-old-cache', activeCacheName]);
    expect(app.serviceWorker.clients.claim).toHaveBeenCalledOnce();
  });

  it('serves cached shell and category data offline, with navigation fallback to index', async () => {
    const app = createServiceWorker();
    await install(app);
    app.setOffline(true);

    const shellResponse = await request(app, { path: './style.css' });
    expect(shellResponse.body).toBe('cached:./style.css');

    const categoryResponse = await request(app, {
      path: './databases/categories/general_pl.json',
    });
    expect(categoryResponse.body).toBe(packBody('offline fixture'));

    const fallback = await request(app, { path: './missing-route', mode: 'navigate' });
    expect(fallback.body).toBe('cached:./index.html');
  });

  it('refreshes the catalog online and caches newly opened packs for offline use', async () => {
    const app = createServiceWorker();
    await install(app);
    const path = './databases/list.json';
    const packPath = 'databases/new_pack.json';
    const catalog = [{ path: packPath }];
    app.serve(path, JSON.stringify(catalog));
    app.serve(packPath, packBody('new pack'));

    expect(await (await request(app, { path })).json()).toEqual(catalog);
    expect(app.requestOptions.get(cacheKey(path))).toEqual({ cache: 'no-cache' });
    expect(await (await request(app, { path: packPath })).json()).toMatchObject({ name: 'new pack' });

    app.setOffline(true);
    expect(await (await request(app, { path })).json()).toEqual(catalog);
    expect(await (await request(app, { path: packPath })).json()).toMatchObject({ name: 'new pack' });
  });

  it('keeps the previous offline pack after a 200 response with HTML or invalid JSON', async () => {
    const app = createServiceWorker();
    await install(app);
    const path = './databases/categories/general_pl.json';
    for (const body of [
      '<html>Unavailable</html>',
      '{"name":"bad","questions":[null]}',
      '{"name":"bad","questions":[{"question":"Q","answer":"A","options":[{},"A"]}]}',
    ]) {
      app.serve(path, body);
      expect((await request(app, { path })).body).toBe(packBody('offline fixture'));
    }
    app.setOffline(true);
    expect((await request(app, { path })).body).toBe(packBody('offline fixture'));
    app.setOffline(false);
    app.serve(path, packBody('updated pack'));
    await request(app, { path });
    expect(app.requestOptions.get(cacheKey(path))).toEqual({ cache: 'no-cache' });
    app.setOffline(true);
    expect((await request(app, { path })).body).toBe(packBody('updated pack'));
  });

  it('carries forward the valid catalog and packs on a worker update during a broken deployment', async () => {
    const app = createServiceWorker();
    const catalogPath = './databases/list.json';
    const path = './databases/categories/general_pl.json';
    const catalog = [{ path: path.slice(2) }];
    const old = await app.cacheStorage.open('trivia-board-game-v29');
    await old.put(catalogPath, response(JSON.stringify(catalog)));
    await old.put(path, response(packBody('previous version')));
    app.serve(catalogPath, '<html>Unavailable</html>');
    app.serve(path, '<html>Unavailable</html>');

    await install(app);
    await activate(app);
    app.setOffline(true);
    expect(await (await request(app, { path: catalogPath })).json()).toEqual(catalog);
    expect((await request(app, { path })).body).toBe(packBody('previous version'));
    expect(await app.cacheStorage.keys()).not.toContain('trivia-board-game-v29');
  });

  it('uses the last valid catalog when the server returns an error or invalid data', async () => {
    const app = createServiceWorker();
    await install(app);
    const path = './databases/list.json';
    const installedCatalog = [{ path: 'databases/categories/general_pl.json' }];

    app.serve(path, 'Unavailable', 503);
    expect(await (await request(app, { path })).json()).toEqual(installedCatalog);

    app.serve(path, '<html>Unavailable</html>');
    expect(await (await request(app, { path })).json()).toEqual(installedCatalog);
  });

  it('bypasses CacheStorage for API and non-GET requests', async () => {
    const app = createServiceWorker();
    let respondWithCalled = false;
    app.listeners.get('fetch')({
      request: { url: 'https://api.openai.com/v1/responses', method: 'POST', mode: 'cors' },
      respondWith() { respondWithCalled = true; },
    });
    expect(respondWithCalled).toBe(false);

    app.listeners.get('fetch')({
      request: { url: new URL('./save', appBaseUrl).href, method: 'POST', mode: 'same-origin' },
      respondWith() { respondWithCalled = true; },
    });
    expect(respondWithCalled).toBe(false);
  });
});
