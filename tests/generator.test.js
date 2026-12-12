import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import prompts from '../prompts.json';
import { contentHash, importQuestions } from '../js/trivia/question-records.js';

let generator;
let initialize;
let elements;

function element(tagName) {
  const classes = new Set();
  return {
    tagName,
    value: '',
    dataset: {},
    children: [],
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
      replace: (before, after) => { if (classes.delete(before)) classes.add(after); },
    },
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.children.push(child); },
    querySelector() { return element(); },
    querySelectorAll() { return []; },
    addEventListener(type, handler) { this[type] = handler; },
    set innerHTML(value) { this.html = value; this.children = []; },
    get innerHTML() { return this.html; },
  };
}

beforeEach(async () => {
  vi.resetModules();
  elements = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => ({ trivia_lang: 'en', gen_provider: 'lm_studio' })[key],
    setItem() {},
  });
  vi.stubGlobal('window', { addEventListener(_type, handler) { initialize = handler; } });
  vi.stubGlobal('document', {
    documentElement: {},
    querySelectorAll: () => [],
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element,
  });
  vi.useFakeTimers();
  generator = await import('../js/generator.js');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const question = (id) => ({
  id, question: `Question ${id}?`, answer: 'A', options: ['A', 'B', 'C', 'D'],
});
const pack = (name, questions) => ({ id: name.toLowerCase() + '_en', name, language: 'en', questions });

async function setupVerification(packs, results) {
  const reviewedIds = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, request) => {
    if (!request) return { json: async () => prompts };
    const task = JSON.parse(request.body).messages[1].content;
    const questions = JSON.parse(task.slice(task.indexOf('[')));
    reviewedIds.push(...questions.map(({ id }) => id));
    const content = JSON.stringify({ results: questions.map(results) });
    return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
  }));
  await initialize();
  for (const id of ['filter-cat', 'filter-lang', 'verify-cat-filter', 'verify-lang-filter']) {
    elements.get(id).value = 'ALL';
  }
  for (const data of packs) {
    const file = { name: data.id + '.json', text: async () => JSON.stringify(data) };
    await elements.get('import-cat-file').change({ target: { files: [file] } });
  }
  await elements.get('check-verify-btn').click();
  return reviewedIds;
}

function fileHandle(contents) {
  return {
    replace(value) { contents = value; },
    async getFile() { const snapshot = contents; return { text: async () => snapshot }; },
    createWritable: vi.fn(async () => {
      let next;
      return {
        write: async (value) => { next = value; },
        close: async () => { contents = next; },
        abort: async () => {},
      };
    }),
  };
}

describe('generator', () => {
  it('renders the model suggestion as plain text and preserves its form values', () => {
    const category = { name: 'R&B <klasyka>', description: 'Pytania o "A & B"' };

    const row = generator.renderCategorySuggestion(category, 2);
    const [checkbox, label] = row.children;
    const [name, description] = label.children;

    expect(checkbox.type).toBe('checkbox');
    expect(checkbox.checked).toBe(true);
    expect(label.htmlFor).toBe(checkbox.id);
    expect(checkbox.dataset).toEqual({ name: category.name, desc: category.description });
    expect(name.textContent).toBe(category.name);
    expect(description.textContent).toBe(category.description);
    expect(row.innerHTML).toBeUndefined();
  });

  it('allocates distinct ZIP filenames without consuming another pack’s original name', () => {
    const names = ['rzym_pl.json', 'rzym_pl.json', 'rzym_pl_2.json', 'RZYM_PL.JSON'];
    const packs = names.map((filename, id) => ({ filename, data: { id } }));

    const entries = generator.assignArchiveFilenames(packs);

    expect(entries.map(({ filename }) => filename)).toEqual([
      'rzym_pl.json', 'rzym_pl_3.json', 'rzym_pl_2.json', 'RZYM_PL_4.JSON',
    ]);
    expect(entries.map(({ data }) => data.id)).toEqual([0, 1, 2, 3]);
    expect(packs.map(({ filename }) => filename)).toEqual(names);
  });

  it('saves additions into the imported pack and detects subsequent external edits', async () => {
    const original = pack('Quiz', [question('old')]);
    const raw = JSON.stringify(original);
    const handle = fileHandle(raw);
    const pool = [];
    await importQuestions(original, 'quiz_en.json', pool, await contentHash(raw), handle);
    pool.push({ ...question('new'), category: 'Quiz', language: 'en' });
    const packs = generator.buildCategoryObjects('Quiz', 'ALL', { questions: pool });

    expect(packs).toHaveLength(1);
    expect(packs[0].data.questions.map(({ id }) => id)).toEqual(['old', 'new']);
    await generator.writeCategoryFile(handle, packs[0]);
    pool[0].question = 'Edited in generator';
    await generator.writeCategoryFile(handle, generator.buildCategoryObjects('Quiz', 'ALL', { questions: pool })[0]);
    const saved = JSON.parse(await (await handle.getFile()).text());
    expect(saved.questions[0].question).toBe('Edited in generator');

    saved.questions[0].question = 'Edited separately';
    handle.replace(JSON.stringify(saved));
    await expect(generator.writeCategoryFile(handle, packs[0])).rejects.toThrow('differs');
    expect(handle.createWritable).toHaveBeenCalledTimes(2);
    expect(JSON.parse(await (await handle.getFile()).text())).toEqual(saved);

    handle.replace(raw);
    await expect(generator.writeCategoryFile(handle, packs[0])).rejects.toThrow('differs');
    expect(await (await handle.getFile()).text()).toBe(raw);
  });

  it('blocks overwriting a file changed while the writer was open', async () => {
    const original = pack('Quiz', [question('old')]);
    const raw = JSON.stringify(original);
    const handle = fileHandle(raw);
    const changed = JSON.stringify({ ...original, description: 'External edit' });
    const close = vi.fn();
    const abort = vi.fn(async () => {});
    handle.createWritable.mockResolvedValue({
      write: async () => { handle.replace(changed); }, close, abort,
    });
    const pool = [];
    await importQuestions(original, 'quiz_en.json', pool, await contentHash(raw));
    const [exported] = generator.buildCategoryObjects('Quiz', 'ALL', { questions: pool });
    await expect(generator.writeCategoryFile(handle, exported)).rejects.toThrow('differs');
    expect(close).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledOnce();
    expect(await (await handle.getFile()).text()).toBe(changed);
  });

  it('applies bulk approvals only to the visible category', async () => {
    await setupVerification([pack('Alpha', [question('a')]), pack('Beta', [question('b')])], ({ id }) =>
      ({ id, status: 'issues_found', issues: ['Too short'], suggested: { question: `Revised ${id}` } })
    );
    await elements.get('run-verify-btn').click();
    elements.get('verify-cat-filter').value = 'Alpha';
    elements.get('verify-cat-filter').change();
    await elements.get('save-all-verify-btn').click();
    const rows = elements.get('questions-table-body').children.map(({ innerHTML }) => innerHTML);
    expect(rows[0]).toContain('Revised a');
    expect(rows[1]).toContain('Question b?');

    elements.get('verify-cat-filter').value = 'Beta';
    elements.get('verify-cat-filter').change();
    expect(elements.get('verify-list').children).toHaveLength(1);
  });

  it('reports uncertainty and findings without suggestions', async () => {
    await setupVerification([pack('Quiz', [question('a'), question('b')])], ({ id }) =>
      id === 'a' ? { id, status: 'issues_found', issues: ['Ambiguous'] } : { id, status: 'uncertain' }
    );
    await elements.get('run-verify-btn').click();
    expect(elements.get('verify-list').innerHTML).toContain('No suggested changes');
    expect(elements.get('verify-list').children.map((node) => node.textContent)).toEqual([
      'Issues found · Question a? · Ambiguous', 'Uncertain · Question b?',
    ]);
  });

  it('keeps serial and forced review exclusive and advances beyond the first 500', async () => {
    const reviewedIds = await setupVerification(
      [pack('Quiz', Array.from({ length: 501 }, (_, i) => question(String(i))))],
      ({ id }) => ({ id, status: 'passed' })
    );
    const serial = elements.get('verify-unverified-only');
    const forced = elements.get('verify-force-reverify');
    serial.checked = true;
    forced.checked = true;
    forced.change();
    expect(serial.checked).toBe(false);
    serial.checked = true;
    serial.change();
    expect(forced.checked).toBe(false);

    await elements.get('run-verify-btn').click();
    expect(reviewedIds).toHaveLength(500);
    await elements.get('next-batch-verify-btn').click();
    expect(reviewedIds).toHaveLength(501);
    expect(new Set(reviewedIds).size).toBe(501);
  });
});
