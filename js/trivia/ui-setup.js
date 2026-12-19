/**
 * @file ui-setup.js
 * Setup screen helpers (language, categories, players, presets).
 */

import { CONFIG, translations } from './config.js';
import { gameState, setState } from './state.js';
import { UI } from './dom.js';
import { notify } from './error-bus.js';
import { isSelectedDatabaseReady, loadCategoryCatalog, resolveCategoryIds } from './category-selection.js';
import { getApiAdapter } from './services/api-service.js';

/**
 * Automatically adjusts the height of a textarea to fit its content.
 * Uses modern CSS field-sizing: content with JS fallback.
 * @param {HTMLTextAreaElement} textarea - The textarea element to resize.
 */
export function autoResizeTextarea(textarea) {
  if ('fieldSizingMode' in textarea.style) {
    textarea.style.fieldSizing = 'content';
    textarea.style.height = 'auto';
  } else {
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }
}

/**
 * Dynamically scans the databases directory (or lists from list.json) and populates the database select selector.
 */
export async function populateDatabaseSelector() {
  const select = UI.dbPresetSelect;
  if (!select) return;

  const lang = gameState.currentLanguage || 'pl';
  let dbList = [];

  // 1. Try to fetch list.json
  try {
    dbList = await loadCategoryCatalog();
    console.log('ui-setup.js: Loaded database list from list.json:', dbList);
  } catch (e) {
    console.warn('ui-setup.js: Could not load list.json, trying directory parse...', e);
  }

  // 2. If list.json failed or is empty, try parsing the directory listing of databases/
  if (dbList.length === 0) {
    try {
      const res = await fetch('databases/');
      if (res.ok) {
        const text = await res.text();
        // Parse links ending in .json
        const regex = /href="([^"?#]+\.json)"/g;
        let match;
        const files = new Set();
        while ((match = regex.exec(text)) !== null) {
          const parts = match[1].split('/');
          const filename = parts[parts.length - 1];
          if (filename && filename !== 'list.json') {
            files.add(filename);
          }
        }

        dbList = Array.from(files).map((file) => {
          let displayName = file.replace('.json', '');
          displayName = displayName.replace(/_/g, ' ');
          displayName = displayName.charAt(0).toUpperCase() + displayName.slice(1);
          return {
            path: `databases/${file}`,
            name: displayName,
          };
        });
        console.log('ui-setup.js: Scanned databases from directory listing:', dbList);
      }
    } catch (e) {
      console.warn('ui-setup.js: Could not scan databases directory listing:', e);
    }
  }

  // 3. Fallback to hardcoded presets if both methods failed
  if (dbList.length === 0) {
    dbList = [
      {
        path: 'databases/general_pl.json',
        name: lang === 'pl' ? 'Wiedza Ogólna (PL) - Klasyk' : 'General Knowledge (PL) - Classic',
      },
      {
        path: 'databases/general_en.json',
        name: lang === 'pl' ? 'Wiedza Ogólna (EN) - Classic' : 'General Knowledge (EN) - Classic',
      },
    ];
    console.log('ui-setup.js: Using fallback hardcoded databases:', dbList);
  }

  // Populate selector dropdown
  select.innerHTML = '';
  dbList.forEach((db) => {
    const option = document.createElement('option');
    option.value = db.path;
    option.textContent = db.name;
    select.appendChild(option);
  });

  // Add custom uploader option
  const customOption = document.createElement('option');
  customOption.value = 'custom';
  customOption.textContent =
    lang === 'pl' ? '-- Wczytaj własny plik .json --' : '-- Load custom .json file --';
  select.appendChild(customOption);

  // Set value to current database Url
  if (gameState.databaseUrl) {
    select.value = gameState.databaseUrl;
  }
}

/**
 * Sets the UI language and updates all translatable text elements.
 * @param {string} lang - The language code ('pl' or 'en').
 */
export function setLanguage(lang) {
  if (lang !== 'pl' && lang !== 'en') {
    lang = 'pl';
  }
  setState({ currentLanguage: lang }, 'language:update');
  document.documentElement.lang = lang;
  UI.langPlBtn.classList.toggle('active', lang === 'pl');
  UI.langEnBtn.classList.toggle('active', lang === 'en');
  UI.langPlBtn.setAttribute?.('aria-pressed', String(lang === 'pl'));
  UI.langEnBtn.setAttribute?.('aria-pressed', String(lang === 'en'));

  document.querySelectorAll('[data-lang-key]').forEach((el) => {
    const key = el.dataset.langKey;
    if (translations[key] && translations[key][lang]) {
      const translation = translations[key][lang];
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (el.placeholder) el.placeholder = translation;
      } else if (el.title && !el.textContent.trim()) {
        el.title = translation;
      } else {
        el.innerHTML = translation;
      }
    }
  });

  document.querySelectorAll('[data-lang-key][title]').forEach((el) => {
    const key = el.dataset.langKey;
    if (translations[key] && translations[key][lang]) {
      el.title = translations[key][lang];
    }
  });

  document.querySelectorAll('[data-title-lang-key]').forEach((el) => {
    const key = el.dataset.titleLangKey;
    if (translations[key] && translations[key][lang]) {
      el.title = translations[key][lang];
    }
  });

  document.querySelectorAll('[data-lang-key-aria-label]').forEach((el) => {
    const key = el.dataset.langKeyAriaLabel;
    if (translations[key] && translations[key][lang]) {
      el.setAttribute('aria-label', translations[key][lang]);
    }
  });

  if (UI.suggestionModalTitle) {
    UI.suggestionModalTitle.textContent = translations.suggestion_modal_title[lang];
  }
  loadAllCategories();
  updatePlayerNameInputs();
  updateDescriptions();
  populateDatabaseSelector();
}

/**
 * Updates the descriptive text below the game mode and knowledge level selectors.
 */
export function updateDescriptions() {
  const lang = gameState.currentLanguage;
  UI.gameModeDescription.textContent =
    translations[`game_mode_desc_${UI.gameModeSelect.value}`][lang];
  UI.knowledgeLevelDescription.textContent =
    translations[`knowledge_desc_${UI.knowledgeLevelSelect.value}`][lang];
}

/**
 * Populates the category name input fields using auto-sizing textareas.
 * @param {string[]} cats - An array of category names.
 */
export function updateCategoryInputs(cats) {
  if (!UI.categoriesContainer) return;
  UI.categoriesContainer.innerHTML = '';
  const isDbMode = gameState.playMode === 'database';
  for (let i = 0; i < 6; i++) {
    const wrapper = document.createElement('div');
    wrapper.className = 'relative';

    const textarea = document.createElement('textarea');
    textarea.className =
      'category-input mt-1 block w-full px-3 py-2 bg-white border border-gray-300 rounded-md shadow-sm';
    textarea.value = cats[i] || '';
    textarea.style.borderLeft = `5px solid ${CONFIG.CATEGORY_COLORS[i]}`;
    textarea.rows = 1;
    if (isDbMode) {
      textarea.readOnly = true;
      textarea.style.pointerEvents = 'none';
      textarea.style.backgroundColor = 'rgba(243, 244, 246, 0.1)';
      textarea.style.opacity = '0.7';
    } else {
      textarea.addEventListener('input', () => autoResizeTextarea(textarea));
    }

    wrapper.appendChild(textarea);

    UI.categoriesContainer.appendChild(wrapper);

    autoResizeTextarea(textarea);
  }
}

/**
 * Generates the input fields for player names and emoji pickers based on the selected player count.
 */
export function updatePlayerNameInputs() {
  const count = parseInt(UI.playerCountInput.value);
  const lang = gameState.currentLanguage || 'pl';
  const existingPlayers = Array.from(UI.playerNamesContainer.children, (entry) => ({
    name: entry.querySelector('.player-name-input').value,
    emoji: entry.querySelector('.emoji-button').textContent,
  }));
  UI.playerNamesContainer.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const div = document.createElement('div');
    div.className = 'player-entry';
    div.style.setProperty?.('--player-color', CONFIG.PLAYER_COLORS[i % CONFIG.PLAYER_COLORS.length]);

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = existingPlayers[i]?.name ?? '';
    nameInput.className = 'player-name-input flex-grow block w-full px-3 py-2';
    nameInput.placeholder = translations.player_name_placeholder[lang].replace('{i}', i + 1);
    nameInput.setAttribute(
      'aria-label',
      translations.player_name_aria_label[lang].replace('{i}', i + 1)
    );

    const emojiPickerDiv = document.createElement('div');
    emojiPickerDiv.className = 'emoji-picker';
    const emojiButton = document.createElement('button');
    emojiButton.type = 'button';
    emojiButton.className = 'emoji-button';
    emojiButton.textContent =
      existingPlayers[i]?.emoji ?? CONFIG.EMOJI_OPTIONS[i % CONFIG.EMOJI_OPTIONS.length];
    const emojiPanel = document.createElement('div');
    emojiPanel.className = 'emoji-panel';
    emojiPanel.id = `player-${i + 1}-emoji-options`;
    emojiPanel.setAttribute('role', 'group');
    emojiPanel.setAttribute(
      'aria-label',
      translations.player_avatar_options[lang].replace('{i}', i + 1)
    );
    emojiButton.setAttribute('aria-haspopup', 'true');
    emojiButton.setAttribute('aria-expanded', 'false');
    emojiButton.setAttribute('aria-controls', emojiPanel.id);
    emojiButton.setAttribute(
      'aria-label',
      translations.player_avatar_button[lang].replace('{i}', i + 1)
    );

    CONFIG.EMOJI_OPTIONS.forEach((emoji) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'emoji-option';
      option.textContent = emoji;
      option.setAttribute(
        'aria-label',
        translations.player_avatar_option[lang]
          .replace('{emoji}', emoji)
          .replace('{i}', i + 1)
      );
      option.setAttribute('aria-pressed', String(emoji === emojiButton.textContent));
      option.addEventListener('click', () => {
        emojiButton.textContent = emoji;
        emojiPanel.querySelectorAll('.emoji-option').forEach((candidate) => {
          candidate.setAttribute('aria-pressed', String(candidate === option));
        });
        emojiPanel.classList.remove('active');
        emojiButton.setAttribute('aria-expanded', 'false');
        emojiButton.focus();
      });
      emojiPanel.appendChild(option);
    });

    emojiButton.addEventListener('click', (e) => {
      e.preventDefault();
      const wasOpen = emojiPanel.classList.contains('active');
      document.querySelectorAll('.emoji-panel.active').forEach((other) => {
        other.classList.remove('active', 'open-upward');
        other.parentElement?.querySelector?.('.emoji-button')?.setAttribute('aria-expanded', 'false');
      });
      const isOpen = !wasOpen;
      if (isOpen) {
        emojiPanel.classList.add('active');
        if (typeof window !== 'undefined' && emojiButton.getBoundingClientRect) {
          const btnRect = emojiButton.getBoundingClientRect();
          const viewH = window.innerHeight || 800;
          const viewW = window.innerWidth || 1280;
          const panelWidth = Math.min(320, viewW * 0.78);
          const spaceBelow = viewH - btnRect.bottom;
          const spaceAbove = btnRect.top;
          const openUpward = spaceBelow < 236 && spaceAbove > spaceBelow;
          emojiPanel.classList.toggle('open-upward', openUpward);
          emojiPanel.style.position = 'fixed';
          emojiPanel.style.right = 'auto';
          emojiPanel.style.bottom = 'auto';
          const left = Math.max(8, Math.min(viewW - panelWidth - 8, btnRect.right - panelWidth));
          emojiPanel.style.left = `${left}px`;
          if (openUpward) {
            emojiPanel.style.top = 'auto';
            emojiPanel.style.bottom = `${Math.max(8, viewH - btnRect.top + 6)}px`;
          } else {
            emojiPanel.style.top = `${Math.max(8, btnRect.bottom + 6)}px`;
          }
        }
      }
      emojiButton.setAttribute('aria-expanded', String(isOpen));
    });

    emojiPickerDiv.appendChild(emojiButton);
    emojiPickerDiv.appendChild(emojiPanel);

    div.appendChild(nameInput);
    div.appendChild(emojiPickerDiv);

    if (count > 1) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'player-remove-btn';
      removeBtn.textContent = '×';
      removeBtn.setAttribute(
        'aria-label',
        translations.remove_player_label[lang].replace('{i}', i + 1)
      );
      removeBtn.title = translations.remove_player_label[lang].replace('{i}', i + 1);
      removeBtn.addEventListener('click', () => {
        const remaining = Array.from(UI.playerNamesContainer.children)
          .filter((_, idx) => idx !== i)
          .map((entry) => ({
            name: entry.querySelector('.player-name-input').value,
            emoji: entry.querySelector('.emoji-button').textContent,
          }));
        UI.playerCountInput.value = String(remaining.length);
        UI.playerNamesContainer.innerHTML = '';
        remaining.forEach((player, idx) => {
          const stub = document.createElement('div');
          const stubInput = document.createElement('input');
          stubInput.className = 'player-name-input';
          stubInput.value = player.name;
          const stubPicker = document.createElement('div');
          const stubBtn = document.createElement('button');
          stubBtn.className = 'emoji-button';
          stubBtn.textContent = player.emoji;
          stubPicker.appendChild(stubBtn);
          stub.appendChild(stubInput);
          stub.appendChild(stubPicker);
          if (idx >= 0) UI.playerNamesContainer.appendChild(stub);
        });
        updatePlayerNameInputs();
        updateQuickStartCard();
      });
      div.appendChild(removeBtn);
    }

    UI.playerNamesContainer.appendChild(div);
  }

  if (UI.shufflePlayersBtn) {
    UI.shufflePlayersBtn.disabled = count < 2;
  }
  updateQuickStartCard();
}

export function shufflePlayerEntries() {
  const entries = Array.from(UI.playerNamesContainer.children);
  if (entries.length < 2) return;
  const players = entries.map((entry) => ({
    name: entry.querySelector('.player-name-input').value,
    emoji: entry.querySelector('.emoji-button').textContent,
  }));
  for (let i = players.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [players[i], players[j]] = [players[j], players[i]];
  }
  entries.forEach((entry, idx) => {
    entry.querySelector('.player-name-input').value = players[idx].name;
    entry.querySelector('.emoji-button').textContent = players[idx].emoji;
  });
}

/**
 * Loads all category metadata from databases/list.json into state.
 */
export async function loadAllCategories() {
  try {
    const catalog = await loadCategoryCatalog();
    const custom = (gameState.allCategories || []).filter((category) => category.is_custom);
    gameState.allCategories = [...catalog, ...custom];
    if (UI.catalogCountBadge) {
      UI.catalogCountBadge.textContent = String(gameState.allCategories.length);
    }
    renderSelectedCategoriesPreview();
  } catch (e) {
    console.error('Failed to load category metadata:', e);
  }
}

export function updateQuickStartCard() {
  if (!UI.quickStartCard) return;
  const ready = isSelectedDatabaseReady(gameState);
  UI.quickStartCard.classList.toggle('hidden', !ready);
  if (!ready) return;

  const lang = gameState.currentLanguage || 'pl';
  const count = parseInt(UI.playerCountInput?.value, 10) || 2;
  if (UI.quickStartMeta) {
    UI.quickStartMeta.textContent =
      count === 1
        ? translations.quick_start_player_single[lang]
        : translations.quick_start_players[lang].replace('{count}', String(count));
  }
  if (UI.quickStartCategories) {
    UI.quickStartCategories.innerHTML = '';
    (gameState.loadedDatabase?.categories || []).slice(0, 6).forEach((name, idx) => {
      const chip = document.createElement('span');
      chip.className = 'quick-start-chip';
      const dot = document.createElement('span');
      dot.className = 'quick-start-dot';
      dot.style.backgroundColor = CONFIG.CATEGORY_COLORS[idx];
      dot.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.textContent = name;
      chip.append(dot, text);
      UI.quickStartCategories.appendChild(chip);
    });
  }
}

function updateSmartRandomLabel(selectedCount) {
  const label = document.getElementById('random-select-wizard-label');
  if (!label) return;
  const lang = gameState.currentLanguage || 'pl';
  if (selectedCount > 0 && selectedCount < 6) {
    label.textContent = translations.fill_remaining_random[lang].replace(
      '{count}',
      String(6 - selectedCount)
    );
  } else {
    label.textContent = translations.btn_random_select_6[lang];
  }
}

/**
 * Renders the 6 permanent color-coded category slots on the setup screen.
 */
export function renderSelectedCategoriesPreview() {
  if (!UI.selectedCategoriesPreview) return;
  UI.selectedCategoriesPreview.innerHTML = '';
  const lang = gameState.currentLanguage || 'pl';
  const selectedIds = resolveCategoryIds(gameState.selectedCategoryIds, gameState.allCategories);

  for (let index = 0; index < 6; index++) {
    const id = selectedIds[index];
    const cat = id ? gameState.allCategories?.find((c) => c.id === id) : null;
    const color = CONFIG.CATEGORY_COLORS[index];

    if (cat) {
      const slot = document.createElement('div');
      slot.className = 'category-slot';
      slot.style.setProperty?.('--slot-color', color);

      const main = document.createElement('div');
      main.className = 'category-slot-main';

      const dot = document.createElement('span');
      dot.className = 'category-slot-dot';
      dot.setAttribute('aria-hidden', 'true');

      const langBadge = document.createElement('span');
      langBadge.className = 'category-slot-lang';
      langBadge.textContent = (cat.language || 'pl').toUpperCase();

      const name = document.createElement('span');
      name.className = 'category-slot-name';
      name.textContent = cat.name;

      main.append(dot, langBadge, name);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'category-slot-remove';
      removeBtn.textContent = '×';
      removeBtn.setAttribute(
        'aria-label',
        translations.remove_category_label[lang].replace('{name}', cat.name)
      );
      removeBtn.title = translations.remove_category_label[lang].replace('{name}', cat.name);
      removeBtn.addEventListener('click', () => {
        const nextIds = selectedIds.filter((item) => item !== cat.id);
        applyCategorySelection(nextIds);
      });

      slot.append(main, removeBtn);
      UI.selectedCategoriesPreview.appendChild(slot);
    } else {
      const emptySlot = document.createElement('button');
      emptySlot.type = 'button';
      emptySlot.className = 'category-slot category-slot--empty';
      emptySlot.style.setProperty?.('--slot-color', color);
      emptySlot.textContent = translations.empty_slot_label[lang].replace('{n}', String(index + 1));
      emptySlot.addEventListener('click', () => UI.openCategorySelectorBtn?.click());
      UI.selectedCategoriesPreview.appendChild(emptySlot);
    }
  }

  const selectedCats = selectedIds.map((id) => {
    const cat = gameState.allCategories?.find((c) => c.id === id);
    return cat ? cat.name : '';
  });
  updateCategoryInputs(selectedCats);
  updateSmartRandomLabel(selectedIds.length);
  validateStep3NextButton();
  updateQuickStartCard();
}

export function applyCategorySelection(ids) {
  gameState.selectedCategoryIds = [...ids];
  gameState.databaseUrl = 'categories';
  const api = getApiAdapter();
  api?.saveSettings?.();
  api?.loadDatabase?.('categories');
}

function renderSelectedCategoryTray() {
  if (!UI.categorySelectedTray) return;
  UI.categorySelectedTray.innerHTML = '';
  const lang = gameState.currentLanguage || 'pl';
  const selectedIds = gameState.tempSelectedCategoryIds || [];

  for (let i = 0; i < 6; i++) {
    const id = selectedIds[i];
    const cat = id ? gameState.allCategories?.find((c) => c.id === id) : null;
    const color = CONFIG.CATEGORY_COLORS[i];
    const slot = document.createElement('div');
    slot.className = cat ? 'tray-slot' : 'tray-slot tray-slot--empty';
    slot.style.setProperty?.('--slot-color', color);

    if (cat) {
      const name = document.createElement('span');
      name.className = 'tray-slot-name';
      name.textContent = cat.name;
      name.title = cat.name;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'tray-slot-remove';
      removeBtn.textContent = '×';
      removeBtn.setAttribute(
        'aria-label',
        translations.remove_category_label[lang].replace('{name}', cat.name)
      );
      removeBtn.addEventListener('click', () => toggleCategorySelection(cat.id));
      slot.append(name, removeBtn);
    } else {
      slot.textContent = String(i + 1);
    }
    UI.categorySelectedTray.appendChild(slot);
  }
}

/**
 * Renders the category selection cards in the modal grid.
 */
export function renderCategorySelectionGrid(searchText = '', langFilter = 'all') {
  if (!UI.categorySelectionGrid || !gameState.allCategories) return;
  UI.categorySelectionGrid.innerHTML = '';

  const lang = gameState.currentLanguage || 'pl';
  const query = searchText.toLowerCase().trim();
  const tempSelected = gameState.tempSelectedCategoryIds || [];

  if (UI.categorySearchClear) {
    UI.categorySearchClear.classList.toggle('hidden', !query);
  }

  const filtered = gameState.allCategories.filter((cat) => {
    const matchQuery =
      !query ||
      cat.name.toLowerCase().includes(query) ||
      (cat.description && cat.description.toLowerCase().includes(query));
    const matchLang =
      langFilter === 'all' ||
      (langFilter === 'selected' ? tempSelected.includes(cat.id) : cat.language === langFilter);
    return matchQuery && matchLang;
  });

  if (UI.categorySearchCount) {
    UI.categorySearchCount.textContent = translations.categories_count_status[lang].replace(
      '{count}',
      String(filtered.length)
    );
  }

  if (filtered.length === 0) {
    const noResults = document.createElement('div');
    noResults.className = 'category-empty';
    noResults.textContent =
      gameState.currentLanguage === 'pl'
        ? 'Brak kategorii pasujących do kryteriów.'
        : 'No categories match the criteria.';
    UI.categorySelectionGrid.appendChild(noResults);
    updateSelectionCounter();
    return;
  }

  filtered.forEach((cat, index) => {
    const card = document.createElement('div');
    card.className = 'category-card';
    card.dataset.id = cat.id;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'category-toggle';
    const check = document.createElement('span');
    check.className = 'category-check';
    check.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'category-row-text';
    const name = document.createElement('strong');
    name.textContent =
      langFilter === 'all' || langFilter === 'selected'
        ? `${cat.name} · ${cat.language.toUpperCase()}`
        : cat.name;
    const count = document.createElement('small');
    count.textContent = cat.question_count;
    count.setAttribute(
      'aria-label',
      `${translations.category_questions[lang]}: ${cat.question_count}`
    );
    label.append(name, count);
    toggle.append(check, label);
    toggle.addEventListener('click', () => toggleCategorySelection(cat.id));
    card.appendChild(toggle);

    if (cat.description || cat.updated_at) {
      const detailsButton = document.createElement('button');
      detailsButton.type = 'button';
      detailsButton.className = 'category-details-toggle';
      detailsButton.setAttribute(
        'aria-label',
        translations.category_details[lang].replace('{name}', cat.name)
      );
      detailsButton.setAttribute('aria-expanded', 'false');
      const chevron = document.createElement('span');
      chevron.textContent = '⌄';
      chevron.setAttribute('aria-hidden', 'true');
      detailsButton.appendChild(chevron);
      const details = document.createElement('div');
      details.className = 'category-details';
      details.id = `category-details-${index}`;
      details.hidden = true;
      detailsButton.setAttribute('aria-controls', details.id);
      if (cat.description) {
        const description = document.createElement('p');
        description.textContent = cat.description;
        details.appendChild(description);
      }
      if (cat.updated_at) {
        const updated = document.createElement('p');
        const date = new Date(cat.updated_at).toLocaleDateString(lang);
        updated.textContent = `${translations.category_updated[lang]}: ${date}`;
        details.appendChild(updated);
      }
      detailsButton.addEventListener('click', () => {
        details.hidden = !details.hidden;
        detailsButton.setAttribute('aria-expanded', String(!details.hidden));
      });
      card.append(detailsButton, details);
    }

    UI.categorySelectionGrid.appendChild(card);
  });

  updateSelectionCounter();
}

/**
 * Toggles the selected state of a category in the temporary array.
 */
export function toggleCategorySelection(catId) {
  if (!gameState.tempSelectedCategoryIds) {
    gameState.tempSelectedCategoryIds = [];
  }
  const idx = gameState.tempSelectedCategoryIds.indexOf(catId);
  if (idx > -1) {
    gameState.tempSelectedCategoryIds.splice(idx, 1);
  } else {
    if (gameState.tempSelectedCategoryIds.length >= 6) {
      notify(
        {
          title:
            gameState.currentLanguage === 'pl' ? 'Maksimum 6 kategorii' : 'Maximum 6 categories',
          body:
            gameState.currentLanguage === 'pl'
              ? 'Możesz wybrać maksymalnie 6 kategorii do gry.'
              : 'You can select a maximum of 6 categories for the game.',
        },
        'error'
      );
      return;
    }
    gameState.tempSelectedCategoryIds.push(catId);
  }

  updateSelectionCounter();
}

/**
 * Updates the category selection count in the modal.
 */
export function updateSelectionCounter() {
  if (!gameState.tempSelectedCategoryIds) {
    gameState.tempSelectedCategoryIds = [];
  }
  const selectedIds = gameState.tempSelectedCategoryIds;
  const count = selectedIds.length;
  for (const row of UI.categorySelectionGrid.querySelectorAll('.category-card')) {
    const slotIndex = selectedIds.indexOf(row.dataset.id);
    const selected = slotIndex > -1;
    row.classList?.toggle('is-selected', selected);
    if (selected) {
      row.style?.setProperty?.('--slot-color', CONFIG.CATEGORY_COLORS[slotIndex]);
      row.style?.setProperty?.('--slot-text-color', CONFIG.CATEGORY_TEXT_COLORS[slotIndex]);
    } else {
      row.style?.removeProperty?.('--slot-color');
      row.style?.removeProperty?.('--slot-text-color');
    }
    row.querySelector('.category-toggle').setAttribute('aria-pressed', String(selected));
    row.querySelector('.category-check').textContent = selected ? '✓' : '';
  }
  UI.categorySelectionCounter.textContent =
    gameState.currentLanguage === 'pl' ? `Wybrano ${count} z 6` : `${count} of 6 selected`;
  UI.btnApplyCategorySelection.disabled = count !== 6;
  UI.btnClearCategories.disabled = count === 0;
  renderSelectedCategoryTray();
}

/**
 * Selects 6 categories corresponding to a preset database.
 */
export function applyCategorySelectionPreset(presetName) {
  let ids = [];
  if (presetName === 'classic_pl') {
    ids = [
      'historia_pl',
      'geografia_pl',
      'nauka_pl',
      'kultura_i_sztuka_pl',
      'sport_pl',
      'media_i_rozrywka_pl',
    ];
  } else if (presetName === 'pop_pl') {
    ids = [
      'gry_wideo_pl',
      'kino_i_tv_pl',
      'muzyka_pl',
      'internet_i_memy_pl',
      'ksiazki_i_komiksy_pl',
      'gry_planszowe_i_rpg_pl',
    ];
  } else if (presetName === 'classic_en') {
    ids = [
      'history_en',
      'geography_en',
      'science_en',
      'culture_art_en',
      'sports_en',
      'media_entertainment_en',
    ];
  }

  gameState.tempSelectedCategoryIds = resolveCategoryIds(ids, gameState.allCategories);

  const query = UI.categorySearch.value;
  const activeTab = document.querySelector('#category-selection-modal button.active');
  const lang =
    activeTab && activeTab.id === 'cat-filter-pl'
      ? 'pl'
      : activeTab && activeTab.id === 'cat-filter-en'
        ? 'en'
        : 'all';
  renderCategorySelectionGrid(query, lang);

  notify(
    {
      title: gameState.currentLanguage === 'pl' ? 'Wczytano zestaw' : 'Preset loaded',
      body:
        gameState.currentLanguage === 'pl'
          ? 'Wybrano 6 kategorii z zestawu.'
          : 'Selected 6 categories from the preset.',
    },
    'success'
  );
}

/**
 * Randomly selects 6 categories matching the current filter.
 */
export function applyRandomCategorySelection() {
  const modalOpen = Boolean(
    UI.categorySelectionModal && !UI.categorySelectionModal.classList.contains('hidden')
  );
  const activeTab = document.querySelector('#category-selection-modal button.active');
  let lang = gameState.currentLanguage || 'pl';
  if (modalOpen && activeTab) {
    lang =
      activeTab.id === 'cat-filter-pl'
        ? 'pl'
        : activeTab.id === 'cat-filter-en'
          ? 'en'
          : 'all';
  }

  const currentSelection = modalOpen
    ? [...(gameState.tempSelectedCategoryIds || [])]
    : resolveCategoryIds(gameState.selectedCategoryIds, gameState.allCategories);
  const shouldFillRemaining = currentSelection.length > 0 && currentSelection.length < 6;
  const neededCount = shouldFillRemaining ? 6 - currentSelection.length : 6;
  const exclude = new Set(shouldFillRemaining ? currentSelection : []);

  const pool = (gameState.allCategories || []).filter(
    (c) => (lang === 'all' || c.language === lang) && !exclude.has(c.id)
  );
  if (pool.length < neededCount) {
    notify(
      {
        title: gameState.currentLanguage === 'pl' ? 'Za mało kategorii' : 'Not enough categories',
        body:
          gameState.currentLanguage === 'pl'
            ? 'Brak wystarczającej liczby kategorii w tym języku.'
            : 'Not enough categories available for this language.',
      },
      'error'
    );
    return;
  }

  const shuffled = [...pool].sort(() => 0.5 - Math.random());
  const picked = shuffled.slice(0, neededCount).map((c) => c.id);
  const selectedIds = shouldFillRemaining ? [...currentSelection, ...picked] : picked;

  if (modalOpen) {
    gameState.tempSelectedCategoryIds = selectedIds;
    updateSelectionCounter();
  } else {
    applyCategorySelection(selectedIds);
  }
}

export let currentWizardStep = 1;

/**
 * Navigates to a specific setup wizard step.
 * @param {number} step - The step index (1-3).
 */
export function goToWizardStep(step) {
  if (step < 1 || step > 3) return;
  currentWizardStep = step;

  // 1. Hide all step contents and show the active one
  document.querySelectorAll('.wizard-step-content').forEach((el, index) => {
    if (index + 1 === step) {
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });

  // 2. Update clickable step indicators
  document.querySelectorAll('.step-indicator').forEach((el) => {
    const s = parseInt(el.dataset.step);
    const circle = el.querySelector('.step-circle') || el.querySelector('div');
    if (!circle) return;

    el.classList.toggle('is-completed', s < step);
    el.classList.toggle('is-active', s === step);
    el.classList.toggle('is-future', s > step);
    if (s === step) {
      el.setAttribute('aria-current', 'step');
    } else {
      el.removeAttribute('aria-current');
    }
    circle.textContent = s < step ? '✓' : String(s);
  });

  // 3. Update progress fill bar
  const fillWidth = ((step - 1) / 2) * 100;
  const progressFill = document.getElementById('wizard-progress-fill');
  if (progressFill) {
    progressFill.style.width = `${fillWidth}%`;
  }

  // 4. Update navigation buttons
  const backBtn = document.getElementById('wizard-back-btn');
  const nextBtn = document.getElementById('wizard-next-btn');
  const startBtn = document.getElementById('start-game-btn');

  if (backBtn) {
    backBtn.classList.toggle('invisible', step === 1);
  }

  if (step === 3) {
    if (nextBtn) nextBtn.classList.add('hidden');
    if (startBtn) startBtn.classList.remove('hidden');
  } else {
    if (nextBtn) nextBtn.classList.remove('hidden');
    if (startBtn) startBtn.classList.add('hidden');
  }

  if (step !== 3 && nextBtn) {
    nextBtn.disabled = false;
    nextBtn.style.opacity = '1';
    nextBtn.style.cursor = 'pointer';
  }
  validateStep3NextButton();
}

/**
 * Validates step 3 (Categories) and disables/enables the next and start buttons.
 */
export function validateStep3NextButton() {
  const count = gameState.selectedCategoryIds?.length || 0;
  const ready = isSelectedDatabaseReady(gameState);

  if (UI.startGameBtn) UI.startGameBtn.disabled = !ready;
  const status = document.getElementById('category-load-status');
  if (status) {
    status.textContent = gameState.isLoadingCategories
      ? translations.category_packs_loading[gameState.currentLanguage]
      : '';
  }

  // Update step 3 count badge in real-time
  const countBadge = document.getElementById('wizard-category-count');
  if (countBadge) {
    countBadge.textContent = `${count} / 6`;
    countBadge.classList?.toggle('is-complete', count === 6);
  }

  if (currentWizardStep !== 3) return;
  const nextBtn = document.getElementById('wizard-next-btn');
  if (!nextBtn) return;
  nextBtn.disabled = !ready;
  nextBtn.style.opacity = ready ? '1' : '0.5';
  nextBtn.style.cursor = ready ? 'pointer' : 'not-allowed';
}

/**
 * Clears the temporary selection inside the categories modal.
 */
export function clearCategorySelection() {
  gameState.tempSelectedCategoryIds = [];
  updateSelectionCounter();
}

/**
 * Clears the applied category selection and updates the wizard preview.
 */
export function clearAllCategories() {
  gameState.tempSelectedCategoryIds = [];
  applyCategorySelection([]);
}
