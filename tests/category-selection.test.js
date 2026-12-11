import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSelectedDatabaseReady, resolveCategoryIds } from '../js/trivia/category-selection.js';
import { notify } from '../js/trivia/error-bus.js';
import { gameState, setState } from '../js/trivia/state.js';

vi.mock('../js/trivia/main.js', () => ({ initializeApp: vi.fn() }));
vi.mock('../js/trivia/error-bus.js', () => ({ notify: vi.fn() }));

const astronomy = { id: 'astro_pl', path: '/astro', aliases: ['old_astro_pl', 'older_astro_pl'] };
const translated = { id: 'astro_en', path: '/astro-en' };
let clientAdapter;

function categorySet(prefix) {
  return Array.from({ length: 6 }, (_, index) => {
    const id = `${prefix}-${index}`;
    return { id, path: `/${id}` };
  });
}

function packResponse(path) {
  return { ok: true, json: async () => ({ name: path, questions: [] }) };
}

beforeEach(async () => {
  setState({
    allCategories: [], selectedCategoryIds: [], loadedCategoryIds: [],
    loadedDatabase: null, isLoadingCategories: false, gameId: null,
  });
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  ({ clientAdapter } = await import('../js/trivia/client-adapter.js'));
  notify.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('consolidated category IDs', () => {
  it('resolves saved aliases once, keeping order and separate translations', () => {
    expect(
      resolveCategoryIds(
        ['old_astro_pl', 'missing', 'astro_en', 'older_astro_pl', 'astro_pl'],
        [translated, astronomy]
      )
    ).toEqual(['astro_pl', 'astro_en']);
  });

  it('loads a previously saved selection from the canonical pack path', async () => {
    const categories = [
      astronomy,
      translated,
      ...['a', 'b', 'c', 'd'].map((id) => ({ id, path: '/' + id })),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path) => ({
        ok: true,
        json: async () =>
          path === 'databases/list.json' ? categories : { name: path, questions: [] },
      }))
    );
    setState({
      allCategories: [],
      selectedCategoryIds: ['old_astro_pl', 'astro_en', 'a', 'b', 'c', 'd'],
      gameId: null,
    });

    await clientAdapter.loadDatabase('categories');

    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      'databases/list.json',
      '/astro',
      '/astro-en',
      '/a',
      '/b',
      '/c',
      '/d',
    ]);
    expect(gameState.selectedCategoryIds).toEqual(['astro_pl', 'astro_en', 'a', 'b', 'c', 'd']);
    expect(gameState.loadedDatabase.categories).toEqual([
      '/astro',
      '/astro-en',
      '/a',
      '/b',
      '/c',
      '/d',
    ]);
    expect(isSelectedDatabaseReady(gameState)).toBe(true);
  });

  it('only publishes the latest selection when the older packs finish last', async () => {
    const first = categorySet('first');
    const latest = categorySet('latest');
    let releaseFirst;
    let releaseLatest;
    const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
    const latestGate = new Promise((resolve) => { releaseLatest = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (path) => {
      await (path.startsWith('/first-') ? firstGate : latestGate);
      return packResponse(path);
    }));

    setState({ allCategories: [...first, ...latest], selectedCategoryIds: first.map(({ id }) => id) });
    const firstLoad = clientAdapter.loadDatabase('categories');
    setState({ selectedCategoryIds: latest.map(({ id }) => id) });
    const latestLoad = clientAdapter.loadDatabase('categories');
    expect(isSelectedDatabaseReady(gameState)).toBe(false);

    releaseLatest();
    await latestLoad;
    expect(isSelectedDatabaseReady(gameState)).toBe(true);
    releaseFirst();
    await firstLoad;

    expect(gameState.loadedDatabase.categories).toEqual(latest.map(({ path }) => path));
    expect(window.dispatchEvent).toHaveBeenCalledOnce();
  });

  it('keeps an imported database when an earlier request fails', async () => {
    const first = categorySet('first');
    let failFirst;
    const firstGate = new Promise((_, reject) => { failFirst = reject; });
    vi.stubGlobal('fetch', vi.fn(() => firstGate));

    setState({ allCategories: first, selectedCategoryIds: first.map(({ id }) => id) });
    const firstLoad = clientAdapter.loadDatabase('categories');
    const custom = categorySet('custom');
    const customDatabase = { categories: custom.map(({ id }) => id), questions: [] };
    setState({ selectedCategoryIds: customDatabase.categories });
    clientAdapter.setCustomDatabase(customDatabase);
    failFirst(new Error('offline'));
    await firstLoad;

    expect(gameState.loadedDatabase).toBe(customDatabase);
    expect(isSelectedDatabaseReady(gameState)).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it('does not load packs when the selection is cleared during the catalog fetch', async () => {
    const categories = categorySet('first');
    let finishCatalog;
    const catalogResponse = new Promise((resolve) => { finishCatalog = resolve; });
    const fetch = vi.fn(() => catalogResponse);
    vi.stubGlobal('fetch', fetch);
    setState({ selectedCategoryIds: categories.map(({ id }) => id) });

    const pending = clientAdapter.loadDatabase('categories');
    setState({ selectedCategoryIds: [] });
    await clientAdapter.loadDatabase('categories');
    finishCatalog({ ok: true, json: async () => categories });
    await pending;

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('databases/list.json');
    expect(gameState.selectedCategoryIds).toEqual([]);
    expect(isSelectedDatabaseReady(gameState)).toBe(false);
    expect(gameState.isLoadingCategories).toBe(false);
    expect(window.dispatchEvent).not.toHaveBeenCalled();
  });

  it('keeps the game blocked after the latest load fails, then allows a retry', async () => {
    const first = categorySet('first');
    const latest = categorySet('latest');
    const fetch = vi.fn(async (path) => path === latest[0].path
      ? {ok: false, status: 503}
      : packResponse(path));
    vi.stubGlobal('fetch', fetch);
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      setState({ allCategories: [...first, ...latest], selectedCategoryIds: first.map(({ id }) => id) });
      await clientAdapter.loadDatabase('categories');
      expect(isSelectedDatabaseReady(gameState)).toBe(true);

      setState({ selectedCategoryIds: latest.map(({ id }) => id) });
      await clientAdapter.loadDatabase('categories');
      expect(isSelectedDatabaseReady(gameState)).toBe(false);
      expect(gameState.isLoadingCategories).toBe(false);
      expect(notify).toHaveBeenCalledOnce();

      fetch.mockImplementation(async (path) => packResponse(path));
      await clientAdapter.loadDatabase('categories');
      expect(isSelectedDatabaseReady(gameState)).toBe(true);
      expect(gameState.loadedDatabase.categories).toEqual(latest.map(({ path }) => path));
    } finally {
      warning.mockRestore();
    }
  });

  it('returns a question and updates in-memory history even with full localStorage', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem.mockImplementation(() => {
      throw new DOMException('Storage quota reached', 'QuotaExceededError');
    });
    setState({
      loadedDatabase: { questions: [{ category: 'History', question: 'When?', answer: 'Today' }] },
      askedQuestions: ['Physics question'],
    });

    try {
      await expect(clientAdapter.generateQuestion('History')).resolves.toMatchObject({ answer: 'Today' });
      expect(gameState.askedQuestions).toEqual(['Physics question', 'When?']);
      await expect(clientAdapter.generateQuestion('History')).resolves.toMatchObject({ answer: 'Today' });
      expect(gameState.askedQuestions).toEqual(['Physics question', 'When?']);
      expect(localStorage.setItem).toHaveBeenCalledTimes(2);
    } finally {
      warning.mockRestore();
    }
  });
});
