import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let generator;

beforeEach(async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'pl' });
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('document', {
    getElementById: () => null,
    createElement(tagName) {
      return {
        tagName,
        dataset: {},
        children: [],
        append(...children) { this.children.push(...children); },
        set innerHTML(_) { throw new Error('Expected text and DOM properties'); },
      };
    },
  });
  generator = await import('../js/generator.js');
});

afterEach(() => vi.unstubAllGlobals());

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
});
