import { beforeAll, describe, expect, it, vi } from 'vitest';

function makeElement(tagName) {
  const attributes = new Map();
  const listeners = new Map();
  const classes = new Set();
  const element = {
    tagName: tagName.toUpperCase(),
    attributes,
    children: [],
    className: '',
    style: {},
    type: '',
    textContent: '',
    placeholder: '',
    parentElement: null,
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name) => {
        if (classes.has(name)) {
          classes.delete(name);
          return false;
        }
        classes.add(name);
        return true;
      },
    },
    setAttribute: (name, value) => attributes.set(name, String(value)),
    getAttribute: (name) => attributes.get(name) ?? null,
    addEventListener: (type, listener) => listeners.set(type, listener),
    appendChild(child) {
      child.parentElement = element;
      element.children.push(child);
      return child;
    },
    append(...nodes) {
      nodes.forEach((child) => element.appendChild(child));
    },
    querySelectorAll(selector) {
      if (selector === '.emoji-option') {
        return element.children.filter((child) => child.className === 'emoji-option');
      }
      return [];
    },
    querySelector(selector) {
      if (selector === '.player-name-input') return element.children[0];
      if (selector === '.emoji-button') return element.children[1].children[0];
      return null;
    },
    set innerHTML(value) {
      if (value === '') element.children.length = 0;
    },
    focus: vi.fn(),
    click(event = { preventDefault: vi.fn() }) {
      listeners.get('click')?.(event);
    },
  };
  return element;
}

describe('player setup controls', () => {
  beforeAll(() => {
    const elementsById = new Map();
    globalThis.document = {
      getElementById: vi.fn((id) => {
        if (!elementsById.has(id)) elementsById.set(id, makeElement('div'));
        return elementsById.get(id);
      }),
      querySelector: vi.fn(() => null),
      querySelectorAll: vi.fn(() => []),
      createElement: vi.fn((tagName) => makeElement(tagName)),
      documentElement: { classList: { contains: vi.fn(() => false) } },
    };
  });

  it('renders accessible native avatar buttons that work with keyboard and gamepad activation', async () => {
    const { UI } = await import('../js/trivia/dom.js');
    const { CONFIG, translations } = await import('../js/trivia/config.js');
    const { updatePlayerNameInputs } = await import('../js/trivia/ui-setup.js');
    const entries = UI.playerNamesContainer.children;
    UI.playerCountInput.value = '1';

    updatePlayerNameInputs();

    const [nameInput, picker] = entries[0].children;
    const [avatarButton, emojiPanel] = picker.children;
    const [selectedEmoji, nextEmoji] = emojiPanel.children;

    expect(nameInput.getAttribute('aria-label')).toBe('Imię gracza 1');
    expect(avatarButton.type).toBe('button');
    expect(avatarButton.getAttribute('aria-label')).toBe(translations.player_avatar_button.pl.replace('{i}', '1'));
    expect(emojiPanel.getAttribute('role')).toBe('group');
    expect(emojiPanel.children).toHaveLength(CONFIG.EMOJI_OPTIONS.length);
    expect(emojiPanel.children.every((option) => option.tagName === 'BUTTON' && option.type === 'button')).toBe(true);
    expect(selectedEmoji.getAttribute('aria-pressed')).toBe('true');

    avatarButton.click();
    expect(avatarButton.getAttribute('aria-expanded')).toBe('true');
    expect(emojiPanel.classList.contains('active')).toBe(true);

    nextEmoji.click();
    expect(avatarButton.textContent).toBe(CONFIG.EMOJI_OPTIONS[1]);
    expect(nextEmoji.getAttribute('aria-pressed')).toBe('true');
    expect(selectedEmoji.getAttribute('aria-pressed')).toBe('false');
    expect(avatarButton.getAttribute('aria-expanded')).toBe('false');
    expect(emojiPanel.classList.contains('active')).toBe(false);
    expect(avatarButton.focus).toHaveBeenCalledOnce();

    nameInput.value = 'Alicja';
    UI.playerCountInput.value = '2';
    updatePlayerNameInputs();

    expect(entries).toHaveLength(2);
    expect(entries[0].querySelector('.player-name-input').value).toBe('Alicja');
    expect(entries[0].querySelector('.emoji-button').textContent).toBe(CONFIG.EMOJI_OPTIONS[1]);
    expect(entries[1].querySelector('.player-name-input').value).toBe('');
  });

  it('keeps Next and Start disabled until the current category packs are loaded', async () => {
    const { UI } = await import('../js/trivia/dom.js');
    const { setState } = await import('../js/trivia/state.js');
    const { goToWizardStep, validateStep3NextButton } = await import('../js/trivia/ui-setup.js');
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    setState({
      loadedDatabase: { categories: ids, questions: [] },
      selectedCategoryIds: ids,
      loadedCategoryIds: [],
      isLoadingCategories: true,
    });
    goToWizardStep(3);

    const next = document.getElementById('wizard-next-btn');
    expect(next.disabled).toBe(true);
    expect(UI.startGameBtn.disabled).toBe(true);
    expect(document.getElementById('category-load-status').textContent).toBe('Wczytywanie pytań…');

    setState({ loadedCategoryIds: ids, isLoadingCategories: false });
    validateStep3NextButton();
    expect(next.disabled).toBe(false);
    expect(UI.startGameBtn.disabled).toBe(false);
    expect(document.getElementById('category-load-status').textContent).toBe('');
  });

  it('bounds the clickable wizard to 3 steps and fills only missing categories when picking randomly', async () => {
    const { setState, gameState } = await import('../js/trivia/state.js');
    const { goToWizardStep, currentWizardStep, applyRandomCategorySelection } = await import(
      '../js/trivia/ui-setup.js'
    );
    const { UI } = await import('../js/trivia/dom.js');

    goToWizardStep(3);
    expect(currentWizardStep).toBe(3);
    goToWizardStep(4);
    expect(currentWizardStep).toBe(3);

    const allCategories = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({
      id,
      name: id.toUpperCase(),
      language: 'pl',
      question_count: 100,
    }));
    UI.categorySelectionModal.classList.remove('hidden');
    setState({
      currentLanguage: 'pl',
      allCategories,
      tempSelectedCategoryIds: ['a', 'b'],
    });
    applyRandomCategorySelection();
    expect(gameState.tempSelectedCategoryIds).toHaveLength(6);
    expect(gameState.tempSelectedCategoryIds.slice(0, 2)).toEqual(['a', 'b']);
    expect(new Set(gameState.tempSelectedCategoryIds).size).toBe(6);
    UI.categorySelectionModal.classList.add('hidden');
  });
});
