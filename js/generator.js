/* global JSZip */
/**
 * @file generator.js
 * Posiada pełny system CMS: generowanie, importowanie z dołączaniem do kolekcji, edycję (Modal) i filtrowanie.
 */

import { healAndParseJSON, readStoredPreference, writeStoredPreference } from './trivia/utils.js';
import { translations } from './trivia/config.js';
import {
  contentHash,
  currentVerification,
  exportQuestion,
  importQuestions,
  newQuestionId,
  questionFingerprint,
  requireExistingIds,
  storeVerification,
  verificationResponse,
} from './trivia/question-records.js';

let promptsConfig = null;
let generatedQuestions = []; // Główny stan aplikacji (baza pytań w pamięci)
let abortGenController = null;
let isGenerating = false;
let currentEditId = null; // Przechowuje ID obecnie edytowanego pytania w Modalu
let activeSpoilers = []; // Obecnie wykryte spoilery
let activeVerifications = []; // Obecnie sugerowane poprawki weryfikacyjne
let verificationOutcomes = [];
let incompleteVerificationCount = 0;
let isVerifying = false;
let currentLanguage = readStoredPreference('trivia_lang') || 'pl';

function updateApiKeyUI(prov) {
  if (!UI.apiKey) return;
  const needsKey = PROVIDERS[prov].needsKey;
  UI.apiKey.disabled = !needsKey;
  if (!needsKey) {
    UI.apiKey.value = '';
    UI.apiKey.placeholder =
      currentLanguage === 'pl' ? 'Klucz nie jest wymagany' : 'API key not required';
    UI.apiKey.classList.add('opacity-50', 'cursor-not-allowed');
  } else {
    UI.apiKey.placeholder = 'sk-...';
    UI.apiKey.classList.remove('opacity-50', 'cursor-not-allowed');
  }
}

function setLanguage(lang) {
  if (lang !== 'pl' && lang !== 'en') {
    lang = 'pl';
  }
  currentLanguage = lang;
  writeStoredPreference('trivia_lang', lang);
  document.documentElement.lang = lang;

  const langPlBtn = document.getElementById('lang-pl');
  const langEnBtn = document.getElementById('lang-en');
  if (langPlBtn && langEnBtn) {
    if (lang === 'pl') {
      langPlBtn.classList.add('bg-slate-800', 'text-white');
      langPlBtn.classList.remove('bg-slate-850', 'text-gray-400');
      langEnBtn.classList.add('bg-slate-850', 'text-gray-400');
      langEnBtn.classList.remove('bg-slate-800', 'text-white');
    } else {
      langEnBtn.classList.add('bg-slate-800', 'text-white');
      langEnBtn.classList.remove('bg-slate-850', 'text-gray-400');
      langPlBtn.classList.add('bg-slate-850', 'text-gray-400');
      langPlBtn.classList.remove('bg-slate-800', 'text-white');
    }
  }

  if (UI.provider) {
    updateApiKeyUI(UI.provider.value);
  }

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
}

const PROVIDERS = {
  openrouter: {
    url: 'https://openrouter.ai/api/v1',
    needsKey: true,
    defaultModel: 'google/gemini-3-flash-preview',
  },
  openai: { url: 'https://api.openai.com/v1', needsKey: true, defaultModel: 'gpt-4o-mini' },
  lm_studio: { url: 'http://localhost:1234/v1', needsKey: false, defaultModel: '' },
  ollama: { url: 'http://localhost:11434/v1', needsKey: false, defaultModel: '' },
};

// --- DOM References ---
const UI = {
  provider: document.getElementById('gen-provider'),
  apiKey: document.getElementById('gen-api-key'),
  modelSelectBp: document.getElementById('gen-model-select-bp'),
  modelSelectQ: document.getElementById('gen-model-select-q'),
  fetchModelsBtn: document.getElementById('gen-fetch-models'),
  apiUrl: document.getElementById('gen-api-url'),
  dbLang: document.getElementById('db-lang'),
  qPerCategory: document.getElementById('questions-per-category'),
  difficulty: document.getElementById('gen-difficulty'),
  theme: document.getElementById('gen-theme'),
  openCatDirBtn: document.getElementById('open-cat-dir-btn'),
  catDirList: document.getElementById('cat-dir-list'),
  categoriesList: document.getElementById('categories-inputs-list'),
  addCatBtn: document.getElementById('add-cat-btn'),
  clearCatsBtn: document.getElementById('clear-cats-btn'),
  importCatBtn: document.getElementById('import-cat-btn'),
  importCatFile: document.getElementById('import-cat-file'),
  startBtn: document.getElementById('start-gen-btn'),
  stopBtn: document.getElementById('stop-gen-btn'),
  progressPanel: document.getElementById('progress-panel'),
  progressBar: document.getElementById('progress-bar'),
  progressPct: document.getElementById('progress-percentage'),
  progressCounts: document.getElementById('progress-counts'),
  taskStatus: document.getElementById('current-task-status'),
  logs: document.getElementById('gen-logs'),
  reviewPanel: document.getElementById('review-panel'),
  tableBody: document.getElementById('questions-table-body'),
  totalGenCount: document.getElementById('total-gen-count'),
  exportAllBtn: document.getElementById('export-all-btn'),
  saveAllDirBtn: document.getElementById('save-all-dir-btn'),
  categoryDownloadsGrid: document.getElementById('category-downloads-grid'),
  notification: document.getElementById('gen-notification'),
  notificationText: document.getElementById('gen-notification-text'),

  // Batch slider
  batchSize: document.getElementById('batch-size'),
  batchSizeValue: document.getElementById('batch-size-value'),

  // Concurrency slider
  concurrencyLimit: document.getElementById('concurrency-limit'),
  concurrencyValue: document.getElementById('concurrency-value'),

  // Toolbar
  searchInput: document.getElementById('search-q'),
  filterCat: document.getElementById('filter-cat'),
  filterLang: document.getElementById('filter-lang'),
  addManualQBtn: document.getElementById('add-manual-q-btn'),

  // Modal
  modalOverlay: document.getElementById('q-modal'),
  modalContent: document.getElementById('q-modal-content'),
  modalTitle: document.getElementById('q-modal-title'),
  closeModalBtn: document.getElementById('close-modal-btn'),
  cancelModalBtn: document.getElementById('cancel-modal-btn'),
  saveModalBtn: document.getElementById('save-modal-btn'),

  mCat: document.getElementById('modal-cat'),
  mSubcat: document.getElementById('modal-subcat'),
  mLang: document.getElementById('modal-lang'),
  mQ: document.getElementById('modal-q'),
  mO1: document.getElementById('modal-opt-1'),
  mO2: document.getElementById('modal-opt-2'),
  mO3: document.getElementById('modal-opt-3'),
  mO4: document.getElementById('modal-opt-4'),
  mAns: document.getElementById('modal-ans'),
  mExpC: document.getElementById('modal-exp-c'),
  mExpI: document.getElementById('modal-exp-i'),

  // Spoiler check tool references
  checkSpoilersBtn: document.getElementById('check-spoilers-btn'),
  spoilerModal: document.getElementById('spoiler-modal'),
  spoilerModalContent: document.getElementById('spoiler-modal-content'),
  closeSpoilerModalBtn: document.getElementById('close-spoiler-modal-btn'),
  closeSpoilerModalBottomBtn: document.getElementById('close-spoiler-modal-bottom-btn'),
  autofixAllSpoilersBtn: document.getElementById('autofix-all-spoilers-btn'),
  spoilersTableBody: document.getElementById('spoilers-table-body'),
  spoilerCount: document.getElementById('spoiler-count'),
  spoilerStatusMsg: document.getElementById('spoiler-status-msg'),
  saveAllSpoilersBtn: document.getElementById('save-all-spoilers-btn'),
  spoilerLangFilter: document.getElementById('spoiler-lang-filter'),

  // Category suggestion tool references
  suggestCatsBtn: document.getElementById('suggest-cats-btn'),
  suggestCatsModal: document.getElementById('suggest-cats-modal'),
  suggestCatsModalContent: document.getElementById('suggest-cats-modal-content'),
  closeSuggestCatsModalBtn: document.getElementById('close-suggest-cats-modal-btn'),
  closeSuggestCatsModalBottomBtn: document.getElementById('close-suggest-cats-modal-bottom-btn'),
  addSelectedCatsBtn: document.getElementById('add-selected-cats-btn'),
  suggestCatsLoading: document.getElementById('suggest-cats-loading'),
  suggestCatsList: document.getElementById('suggest-cats-list'),
  toggleLoadedCatsBtn: document.getElementById('toggle-loaded-cats-btn'),
  toggleLoadedCatsIcon: document.getElementById('toggle-loaded-cats-icon'),
  loadedCatsCount: document.getElementById('loaded-cats-count'),
  loadedCatsPreviewList: document.getElementById('loaded-cats-preview-list'),

  // Verification tool references
  checkVerifyBtn: document.getElementById('check-verify-btn'),
  verifyModal: document.getElementById('verify-modal'),
  verifyModalContent: document.getElementById('verify-modal-content'),
  closeVerifyModalBtn: document.getElementById('close-verify-modal-btn'),
  closeVerifyModalBottomBtn: document.getElementById('close-verify-modal-bottom-btn'),
  runVerifyBtn: document.getElementById('run-verify-btn'),
  verifyList: document.getElementById('verify-list'),
  verifyStatusMsg: document.getElementById('verify-status-msg'),
  saveAllVerifyBtn: document.getElementById('save-all-verify-btn'),
  verifyLangFilter: document.getElementById('verify-lang-filter'),
  verifyCatFilter: document.getElementById('verify-cat-filter'),
  verifyUnverifiedOnly: document.getElementById('verify-unverified-only'),
  verifyForceReverify: document.getElementById('verify-force-reverify'),
  nextBatchVerifyBtn: document.getElementById('next-batch-verify-btn'),
  verifyLoading: document.getElementById('verify-loading'),
};

// --- Directory browser for existing category JSONs ---
let openedDirHandle = null;

async function openCategoriesDirectory() {
  if (!window.showDirectoryPicker) {
    UI.importCatFile.click();
    return;
  }
  try {
    openedDirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    await renderDirCategoryList();

    const loadAll = confirm(translations.gen_load_confirm[currentLanguage]);
    if (loadAll) {
      await loadAllFromDirectory();
    }
  } catch (err) {
    if (err.name !== 'AbortError')
      showNotification(`${translations.error_title[currentLanguage]}: ${err.message}`, true);
  }
}

async function renderDirCategoryList() {
  if (!openedDirHandle || !UI.catDirList) return;
  UI.catDirList.innerHTML = '';
  const files = [];
  for await (const [name, handle] of openedDirHandle.entries()) {
    if (handle.kind === 'file' && name.endsWith('.json')) files.push({ name, handle });
  }
  files.sort((a, b) => a.name.localeCompare(b.name));

  if (files.length === 0) {
    UI.catDirList.innerHTML = `<p class="text-[11px] text-gray-500 italic text-center py-2">${currentLanguage === 'pl' ? 'Brak plików w katalogu.' : 'No files in folder.'}</p>`;
    UI.catDirList.classList.remove('hidden');
    return;
  }

  const header = document.createElement('div');
  header.className = 'flex items-center justify-between text-[10px] text-gray-500 pb-1';
  header.innerHTML = `
        <span class="truncate">&#128193; <span class="text-gray-400 font-semibold">${escapeHtml(openedDirHandle.name)}</span></span>
        <div class="flex gap-1.5 ml-2 shrink-0">
            <button id="load-all-dir-btn" class="text-indigo-400 font-semibold">&#128229; ${currentLanguage === 'pl' ? 'Wczytaj wszystkie' : 'Load all'}</button>
            <button id="refresh-dir-btn" class="text-indigo-400 font-semibold">&#8635; ${currentLanguage === 'pl' ? 'Odśwież' : 'Refresh'}</button>
        </div>
    `;
  header.querySelector('#refresh-dir-btn').addEventListener('click', renderDirCategoryList);
  header.querySelector('#load-all-dir-btn').addEventListener('click', loadAllFromDirectory);
  UI.catDirList.appendChild(header);

  files.forEach(({ name, handle }) => {
    const item = document.createElement('div');
    item.className =
      'flex items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5';
    item.innerHTML = `
            <span class="text-xs text-gray-300 truncate font-mono">${escapeHtml(name.replace('.json', ''))}</span>
            <button class="load-dir-btn bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-semibold px-2 py-1 rounded">${currentLanguage === 'pl' ? 'Dodaj do puli' : 'Add to pool'}</button>
        `;
    item.querySelector('.load-dir-btn').addEventListener('click', async () => {
      try {
        await handleImportCategory(await handle.getFile(), handle);
      } catch (err) {
        showNotification(`${translations.error_title[currentLanguage]}: ${err.message}`, true);
      }
    });
    UI.catDirList.appendChild(item);
  });
  UI.catDirList.classList.remove('hidden');
}

async function loadAllFromDirectory() {
  if (!openedDirHandle) return;
  let countLoaded = 0;
  let totalFiles = 0;
  try {
    for await (const [name, handle] of openedDirHandle.entries()) {
      if (handle.kind === 'file' && name.endsWith('.json')) {
        totalFiles++;
        const file = await handle.getFile();
        const text = await file.text();
        try {
          const data = JSON.parse(text);
          if (!data.name || !data.questions || !Array.isArray(data.questions)) {
            continue;
          }
          const { conflicts } = await importCategoryData(data, name, text, handle);
          reportImportConflicts(conflicts);
          countLoaded++;
        } catch (e) {
          logConsole(
            `${currentLanguage === 'pl' ? 'Błąd parsowania pliku' : 'Error parsing file'} ${name}: ${e.message}`
          );
        }
      }
    }
    showNotification(
      translations.gen_load_success[currentLanguage]
        .replace('{count}', countLoaded)
        .replace('{total}', totalFiles)
    );
    updateTable();
  } catch (err) {
    showNotification(
      translations.gen_load_error[currentLanguage].replace('{error}', err.message),
      true
    );
  }
}

function addCategoryRow(name = '', description = '') {
  const row = document.createElement('div');
  row.className =
    'category-input-row flex flex-col md:flex-row gap-3 bg-slate-900 border border-slate-850 p-4 rounded-xl relative hover:border-slate-750';

  const nameLabel = translations.gen_category_name_label
    ? translations.gen_category_name_label[currentLanguage]
    : currentLanguage === 'pl'
      ? 'Nazwa Kategorii'
      : 'Category Name';
  const descLabel = translations.gen_category_desc_label
    ? translations.gen_category_desc_label[currentLanguage]
    : currentLanguage === 'pl'
      ? 'Opis (opcjonalnie)'
      : 'Description (optional)';

  row.innerHTML = `
        <div class="flex-grow grid grid-cols-1 md:grid-cols-2 gap-3">
            <div class="flex flex-col">
                <label class="text-[10px] text-gray-400 font-semibold mb-1 uppercase tracking-wider" data-lang-key="gen_category_name_label">${nameLabel}</label>
                <input type="text" class="category-name-input px-3 py-2 bg-slate-800 border border-slate-700 rounded-md text-sm text-white focus:outline-none focus:border-indigo-500">
            </div>
            <div class="flex flex-col">
                <label class="text-[10px] text-gray-400 font-semibold mb-1 uppercase tracking-wider" data-lang-key="gen_category_desc_label">${descLabel}</label>
                <input type="text" class="category-desc-input px-3 py-2 bg-slate-800 border border-slate-700 rounded-md text-sm text-white focus:outline-none focus:border-indigo-500">
            </div>
        </div>
        <div class="flex items-end justify-end md:pb-1">
            <button type="button" class="remove-cat-btn bg-red-950/40 hover:bg-red-900 border border-red-750/30 hover:border-red-600 text-red-400 hover:text-white p-2 rounded-md transition-colors">❌</button>
        </div>
    `;
  row.querySelector('.category-name-input').value = name;
  row.querySelector('.category-desc-input').value = description;
  row.querySelector('.remove-cat-btn').addEventListener('click', () => {
    row.remove();
    if (UI.categoriesList.querySelectorAll('.category-input-row').length === 0) addCategoryRow();
  });
  UI.categoriesList.appendChild(row);
}

function getActiveCategories() {
  const list = [];
  UI.categoriesList.querySelectorAll('.category-input-row').forEach((row) => {
    const nameInput = row.querySelector('.category-name-input');
    const descInput = row.querySelector('.category-desc-input');
    if (nameInput && nameInput.value.trim()) {
      list.push({
        name: nameInput.value.trim(),
        description: descInput ? descInput.value.trim() : '',
      });
    }
  });
  return list;
}

function reportImportConflicts(conflicts) {
  if (!conflicts.length) return;
  const message =
    currentLanguage === 'pl'
      ? 'Konflikty importu. Zachowano otwarte wersje: '
      : 'Import conflicts. Kept the open versions: ';
  logConsole(message + conflicts.join(', '));
  showNotification(message + conflicts.slice(0, 5).join(', '), true);
}

// Workspace: Import DOŁĄCZA do obecnej puli, zamiast czyścić
async function importCategoryData(data, name, text, handle) {
  const revision = await contentHash(text);
  return importQuestions(data, name, generatedQuestions, revision, handle);
}

async function handleImportCategory(file, handle) {
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data.name || !Array.isArray(data.questions)) {
      throw new Error(
        currentLanguage === 'pl' ? 'Nieprawidłowy format pliku JSON.' : 'Invalid JSON file format.'
      );
    }

    const { added, conflicts } = await importCategoryData(data, file.name, text, handle);
    showNotification(
      translations.gen_import_success[currentLanguage]
        .replace('{name}', data.name)
        .replace('{count}', added)
    );
    reportImportConflicts(conflicts);
    updateTable();
  } catch (err) {
    showNotification(
      translations.gen_import_error[currentLanguage].replace('{error}', err.message),
      true
    );
  }
}

// --- AI Category Suggestions ---
async function getExistingCategoryNames() {
  const categories = new Set();

  // 1. Current inputs
  getActiveCategories().forEach((c) => {
    if (c.name.trim()) categories.add(c.name.trim());
  });

  // 2. Already generated/imported questions
  generatedQuestions.forEach((q) => {
    if (q.category && q.category.trim()) categories.add(q.category.trim());
  });

  // 3. Fetch from databases/list.json
  try {
    const res = await fetch('databases/list.json');
    if (res.ok) {
      const dbList = await res.json();
      const targetLang = UI.dbLang.value;
      dbList.forEach((db) => {
        if (db.language === targetLang && db.name) {
          categories.add(db.name.trim());
        }
      });
    }
  } catch (e) {
    logConsole('Błąd pobierania list.json: ' + e.message);
  }

  return Array.from(categories);
}

function openSuggestCatsModal() {
  UI.suggestCatsModal.classList.remove('hidden');
  setTimeout(() => {
    UI.suggestCatsModal.classList.remove('opacity-0');
    UI.suggestCatsModalContent.classList.remove('scale-95');
  }, 10);
  fetchCategorySuggestions();
}

function closeSuggestCatsModal() {
  UI.suggestCatsModal.classList.add('opacity-0');
  UI.suggestCatsModalContent.classList.add('scale-95');
  setTimeout(() => UI.suggestCatsModal.classList.add('hidden'), 200);
}

async function fetchCategorySuggestions() {
  const provider = UI.provider.value;
  const modelBp = UI.modelSelectBp.value;
  const key = UI.apiKey.value.trim();
  const config = PROVIDERS[provider];

  if (config.needsKey && !key) {
    showNotification(translations.gen_api_key_required[currentLanguage], true);
    closeSuggestCatsModal();
    return;
  }

  UI.suggestCatsLoading.classList.remove('hidden');
  UI.suggestCatsList.classList.add('hidden');
  UI.addSelectedCatsBtn.disabled = true;

  try {
    const existing = await getExistingCategoryNames();
    const lang = UI.dbLang.value;

    // Update loaded categories preview in the modal
    if (UI.loadedCatsCount) UI.loadedCatsCount.textContent = existing.length;
    if (UI.loadedCatsPreviewList) {
      UI.loadedCatsPreviewList.innerHTML = '';
      if (existing.length === 0) {
        const span = document.createElement('span');
        span.className = 'text-xs text-gray-500 italic py-1 w-full';
        span.textContent =
          currentLanguage === 'pl' ? 'Brak załadowanych kategorii.' : 'No loaded categories.';
        UI.loadedCatsPreviewList.appendChild(span);
      } else {
        existing.forEach((cat) => {
          const badge = document.createElement('span');
          badge.className =
            'bg-slate-800 border border-slate-700/60 text-gray-300 text-[10px] font-medium px-2 py-0.5 rounded-md';
          badge.textContent = cat;
          UI.loadedCatsPreviewList.appendChild(badge);
        });
      }
      // Ensure list is hidden and rotation reset when loading new suggestions
      UI.loadedCatsPreviewList.classList.add('hidden');
      if (UI.toggleLoadedCatsIcon) {
        UI.toggleLoadedCatsIcon.style.transform = 'rotate(0deg)';
      }
    }

    const fallbackPrompts = {
      pl: {
        system: 'Jesteś ekspertem projektowania teleturniejów i baz wiedzy.',
        instruction:
          'Zadaniem jest zasugerowanie dokładnie 18 nowych, unikalnych, różnorodnych i ciekawych kategorii dla pytań quizowych w oparciu o listę już istniejących kategorii, opcjonalny motyw przewodni i wybrany język.\nDla każdej kategorii stwórz krótką nazwę (max 3-4 słowa) oraz krótki opis (temat/motyw przewodni, max 10-12 słów).\nZadbaj o wysokie zróżnicowanie propozycji:\n- Część z nich (ok. połowa) powinna być powiązana lub komplementarna do już istniejących kategorii (uzupełniając je lub rozwijając ich motywy).\n- Druga część powinna iść w zupełnie nowych, niezagospodarowanych kierunkach i dziedzinach wiedzy (kreatywne, niespodziewane i oryginalne tematy).\nSugestie muszą pasować do wybranego języka i nie mogą się powtarzać semantycznie.\n\nFORMAT JSON (zwróć wyłącznie ten obiekt):\n{\n  "categories": [\n    {\n      "name": "Nazwa nowej kategorii",\n      "description": "Krótki opis / motyw przewodni"\n    }\n  ]\n}',
        task_template:
          'Istniejące kategorie: {existing_categories}\nMotyw przewodni: {theme}\nJęzyk docelowy: {language}',
      },
      en: {
        system: 'You are an expert in quiz design and knowledge databases.',
        instruction:
          'Your task is to suggest exactly 18 new, unique, diverse, and interesting trivia categories based on the list of existing categories, an optional theme, and the target language.\nFor each category, provide a short name (max 3-4 words) and a brief description (theme/focus, max 10-12 words).\nEnsure high diversity among the suggestions:\n- About half of the suggestions should be related or complementary to the existing categories (extending or supplementing them).\n- The other half should explore completely new, untapped directions and domains of knowledge (creative, unexpected, and original topics).\nSuggestions must be appropriate for the target language and not overlap semantically.\n\nJSON FORMAT (return strictly this object):\n{\n  "categories": [\n    {\n      "name": "New Category Name",\n      "description": "Brief description / theme"\n    }\n  ]\n}',
        task_template:
          'Existing categories: {existing_categories}\nTheme: {theme}\nTarget language: {language}',
      },
    };

    const promptData =
      promptsConfig?.suggest_categories?.[lang] || fallbackPrompts[lang] || fallbackPrompts['en'];
    const system =
      promptData.system +
      '\n' +
      (Array.isArray(promptData.instruction)
        ? promptData.instruction.join('\n')
        : promptData.instruction);
    const theme = UI.theme.value.trim() || (lang === 'pl' ? 'brak' : 'none');
    const prompt = promptData.task_template
      .replace(
        '{existing_categories}',
        existing.length > 0
          ? existing.join(', ')
          : lang === 'pl'
            ? 'brak (zacznij od zera)'
            : 'none (start from scratch)'
      )
      .replace('{theme}', theme)
      .replace('{language}', lang);

    const res = await callLLM(provider, modelBp, system, prompt);
    if (!res || !Array.isArray(res.categories)) {
      throw new Error('Invalid format from AI');
    }

    UI.suggestCatsList.replaceChildren(...res.categories.map(renderCategorySuggestion));

    UI.suggestCatsLoading.classList.add('hidden');
    UI.suggestCatsList.classList.remove('hidden');
    UI.addSelectedCatsBtn.disabled = false;
  } catch (err) {
    logConsole('Błąd sugerowania kategorii: ' + err.message);
    showNotification(translations.gen_suggest_fetch_error[currentLanguage], true);
    closeSuggestCatsModal();
  }
}

export function renderCategorySuggestion(category, index) {
  const row = document.createElement('div');
  row.className =
    'flex items-start gap-3 bg-slate-950 p-3 rounded-lg border border-slate-800 hover:border-slate-700 transition-colors';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = `suggest-cat-${index}`;
  checkbox.className = 'mt-1 h-4 w-4 rounded border-slate-700 bg-slate-800 text-indigo-600 focus:ring-indigo-500';
  checkbox.checked = true;
  checkbox.dataset.name = category.name;
  checkbox.dataset.desc = category.description || '';

  const label = document.createElement('label');
  label.htmlFor = checkbox.id;
  label.className = 'flex-grow cursor-pointer select-none';
  const name = document.createElement('span');
  name.className = 'block text-sm font-bold text-white';
  name.textContent = checkbox.dataset.name;
  const description = document.createElement('span');
  description.className = 'block text-xs text-gray-400 mt-0.5';
  description.textContent = checkbox.dataset.desc;
  label.append(name, description);
  row.append(checkbox, label);
  return row;
}

function addSelectedSuggestedCategories() {
  const emptyRows = [];
  UI.categoriesList.querySelectorAll('.category-input-row').forEach((row) => {
    const nameInput = row.querySelector('.category-name-input');
    if (nameInput && !nameInput.value.trim()) {
      emptyRows.push(row);
    }
  });

  let addedCount = 0;
  UI.suggestCatsList.querySelectorAll('input[type="checkbox"]:checked').forEach((cb) => {
    const { name, desc } = cb.dataset;

    if (emptyRows.length > 0) {
      const rowToOverwrite = emptyRows.shift();
      const nameInput = rowToOverwrite.querySelector('.category-name-input');
      const descInput = rowToOverwrite.querySelector('.category-desc-input');
      if (nameInput) nameInput.value = name;
      if (descInput) descInput.value = desc;
    } else {
      addCategoryRow(name, desc);
    }
    addedCount++;
  });

  if (addedCount > 0) {
    showNotification(
      translations.gen_suggest_added_notification[currentLanguage].replace('{count}', addedCount)
    );
  }
  closeSuggestCatsModal();
}

// --- Init ---
async function initialize() {
  try {
    const res = await fetch('prompts.json');
    promptsConfig = await res.json();
  } catch (e) {
    logConsole('Błąd wczytywania prompts.json: ' + e.message);
  }

  UI.categoriesList.innerHTML = '';
  addCategoryRow();

  const savedProvider = readStoredPreference('gen_provider') || 'openrouter';
  UI.provider.value = savedProvider;

  updateApiKeyUI(savedProvider);
  UI.apiUrl.value =
    readStoredPreference(`trivia_url_${savedProvider}`) || PROVIDERS[savedProvider].url || '';

  UI.provider.addEventListener('change', (e) => {
    const prov = e.target.value;
    writeStoredPreference('gen_provider', prov);
    UI.apiKey.value = '';
    UI.apiUrl.value = readStoredPreference(`trivia_url_${prov}`) || PROVIDERS[prov].url || '';
    updateApiKeyUI(prov);
    updateModelDropdown(prov);
  });

  UI.apiUrl.addEventListener('input', (e) => {
    writeStoredPreference(`trivia_url_${UI.provider.value}`, e.target.value.trim());
  });

  UI.addCatBtn.addEventListener('click', () => addCategoryRow());
  UI.clearCatsBtn.addEventListener('click', () => {
    UI.categoriesList.innerHTML = '';
    addCategoryRow();
  });

  // Batch slider live display
  UI.batchSize.addEventListener('input', () => {
    UI.batchSizeValue.textContent = UI.batchSize.value;
  });

  // Concurrency slider live display
  UI.concurrencyLimit.addEventListener('input', () => {
    UI.concurrencyValue.textContent = UI.concurrencyLimit.value;
  });

  UI.openCatDirBtn.addEventListener('click', () => openCategoriesDirectory());
  UI.importCatBtn.addEventListener('click', () => UI.importCatFile.click());
  UI.importCatFile.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    UI.importCatFile.value = '';
    await handleImportCategory(file);
  });

  // Nasłuchiwacze na modele
  UI.modelSelectBp.addEventListener('change', (e) =>
    writeStoredPreference(`trivia_model_bp_${UI.provider.value}`, e.target.value)
  );
  UI.modelSelectQ.addEventListener('change', (e) =>
    writeStoredPreference(`trivia_model_q_${UI.provider.value}`, e.target.value)
  );
  UI.fetchModelsBtn.addEventListener('click', () => fetchModels());
  UI.startBtn.addEventListener('click', () => startGeneration());
  UI.stopBtn.addEventListener('click', () => stopGeneration());
  UI.exportAllBtn.addEventListener('click', () => exportAllCategories());
  UI.saveAllDirBtn.addEventListener('click', () => saveCategoriesToDirectory());

  // Toolbar Listeners
  UI.searchInput.addEventListener('input', updateTable);
  UI.filterCat.addEventListener('change', updateTable);
  UI.filterLang.addEventListener('change', updateTable);

  // Modal Listeners
  UI.addManualQBtn.addEventListener('click', () => openModal());
  UI.closeModalBtn.addEventListener('click', closeModal);
  UI.cancelModalBtn.addEventListener('click', closeModal);
  UI.saveModalBtn.addEventListener('click', saveModal);

  // Spoiler Check Listeners
  UI.checkSpoilersBtn.addEventListener('click', openSpoilerModal);
  UI.closeSpoilerModalBtn.addEventListener('click', closeSpoilerModal);
  UI.closeSpoilerModalBottomBtn.addEventListener('click', closeSpoilerModal);
  UI.autofixAllSpoilersBtn.addEventListener('click', rewriteAllSpoilers);
  UI.saveAllSpoilersBtn.addEventListener('click', saveAllSpoilersChanges);
  UI.spoilerLangFilter.addEventListener('change', renderSpoilersTable);

  // Verification Listeners
  UI.checkVerifyBtn.addEventListener('click', openVerifyModal);
  UI.closeVerifyModalBtn.addEventListener('click', closeVerifyModal);
  UI.closeVerifyModalBottomBtn.addEventListener('click', closeVerifyModal);
  UI.runVerifyBtn.addEventListener('click', startFullVerification);
  UI.saveAllVerifyBtn.addEventListener('click', saveAllVerifications);
  UI.verifyLangFilter.addEventListener('change', renderVerificationList);
  UI.verifyCatFilter.addEventListener('change', renderVerificationList);
  UI.nextBatchVerifyBtn.addEventListener('click', () => startFullVerification());
  UI.verifyUnverifiedOnly.addEventListener('change', () => {
    if (UI.verifyUnverifiedOnly.checked) UI.verifyForceReverify.checked = false;
  });
  UI.verifyForceReverify.addEventListener('change', () => {
    if (UI.verifyForceReverify.checked) UI.verifyUnverifiedOnly.checked = false;
  });

  // Category Suggestion Listeners
  UI.suggestCatsBtn.addEventListener('click', openSuggestCatsModal);
  UI.closeSuggestCatsModalBtn.addEventListener('click', closeSuggestCatsModal);
  UI.closeSuggestCatsModalBottomBtn.addEventListener('click', closeSuggestCatsModal);
  UI.addSelectedCatsBtn.addEventListener('click', addSelectedSuggestedCategories);
  if (UI.toggleLoadedCatsBtn) {
    UI.toggleLoadedCatsBtn.addEventListener('click', () => {
      const isHidden = UI.loadedCatsPreviewList.classList.toggle('hidden');
      if (UI.toggleLoadedCatsIcon) {
        UI.toggleLoadedCatsIcon.style.transform = isHidden ? 'rotate(0deg)' : 'rotate(180deg)';
      }
    });
  }

  updateModelDropdown(savedProvider);

  // Language switcher buttons
  const langPlBtn = document.getElementById('lang-pl');
  const langEnBtn = document.getElementById('lang-en');
  if (langPlBtn && langEnBtn) {
    langPlBtn.addEventListener('click', () => setLanguage('pl'));
    langEnBtn.addEventListener('click', () => setLanguage('en'));
  }

  setLanguage(currentLanguage);
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

function logConsole(msg) {
  const time = new Date().toLocaleTimeString();
  const div = document.createElement('div');
  div.textContent = `[${time}] ${msg}`;
  UI.logs.appendChild(div);
  UI.logs.scrollTop = UI.logs.scrollHeight;
}

function showNotification(text, isError = false) {
  UI.notificationText.textContent = text;
  UI.notification.className = `fixed top-5 right-5 px-6 py-3 rounded-lg shadow-xl z-50 transform transition-all duration-300 ${isError ? 'bg-red-600' : 'bg-green-600'} text-white translate-y-0 opacity-100`;
  setTimeout(() => {
    UI.notification.classList.replace('translate-y-0', 'translate-y-[-100px]');
    UI.notification.classList.replace('opacity-100', 'opacity-0');
  }, 4000);
}

async function fetchModels() {
  const provider = UI.provider.value;
  const config = PROVIDERS[provider];
  let baseUrl = UI.apiUrl.value.trim() || config.url;
  if (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1);
  const key = UI.apiKey.value.trim();
  if (config.needsKey && !key) return showNotification('Wymagany jest klucz API!', true);

  UI.fetchModelsBtn.disabled = true;
  UI.fetchModelsBtn.textContent = '...';
  try {
    const headers = key ? { Authorization: `Bearer ${key}` } : {};
    const res = await fetch(`${baseUrl}/models`, { headers });
    if (!res.ok) throw new Error(`Status ${res.status}`);
    const data = await res.json();

    UI.modelSelectBp.innerHTML = '';
    UI.modelSelectQ.innerHTML = '';

    if ((data.data || []).length === 0) {
      updateModelDropdown(provider);
    } else {
      // Pobierz zapisane preferencje dla danego dostawcy
      const savedBp = readStoredPreference(`trivia_model_bp_${provider}`) || config.defaultModel;
      const savedQ = readStoredPreference(`trivia_model_q_${provider}`) || config.defaultModel;

      data.data
        .sort((a, b) => a.id.localeCompare(b.id))
        .forEach((m) => {
          const optBp = document.createElement('option');
          optBp.value = optBp.textContent = m.id;
          if (m.id === savedBp) optBp.selected = true;
          UI.modelSelectBp.appendChild(optBp);

          const optQ = document.createElement('option');
          optQ.value = optQ.textContent = m.id;
          if (m.id === savedQ) optQ.selected = true;
          UI.modelSelectQ.appendChild(optQ);
        });
    }
    showNotification('Modele pobrane!');
  } catch {
    showNotification('Błąd pobierania modeli.', true);
  } finally {
    UI.fetchModelsBtn.disabled = false;
    UI.fetchModelsBtn.textContent = 'Odśwież listę';
  }
}

function updateModelDropdown(provider) {
  const config = PROVIDERS[provider];
  const def = config.defaultModel || 'google/gemini-3-flash-preview';
  UI.modelSelectBp.innerHTML = `<option value="${def}">${def}</option>`;
  UI.modelSelectQ.innerHTML = `<option value="${def}">${def}</option>`;
}

const delay = (ms) => new Promise((res) => setTimeout(res, ms));

async function callLLM(provider, model, system, prompt, signal) {
  const config = PROVIDERS[provider];
  let baseUrl = UI.apiUrl.value.trim() || config.url;
  if (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1);
  const key = UI.apiKey.value.trim();

  const headers = { 'Content-Type': 'application/json' };
  headers['Authorization'] = key ? `Bearer ${key}` : `Bearer none`;
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = window.location.href;
    headers['X-Title'] = 'Trivia Gen';
  }

  const payload = {
    model: model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: prompt },
    ],
    response_format: { type: 'json_object' },
  };
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) throw new Error(`API status ${res.status}`);
  const data = await res.json();
  return healAndParseJSON(data.choices[0].message.content.trim());
}

async function runWithConcurrency(limit, items, taskFn) {
  const results = [];
  const executing = new Set();
  for (const item of items) {
    if (abortGenController.signal.aborted) break;
    const p = Promise.resolve().then(() => taskFn(item));
    results.push(p);
    executing.add(p);
    const clean = () => executing.delete(p);
    p.then(clean, clean);
    if (executing.size >= limit) {
      await Promise.race(executing);
    }
  }
  return Promise.all(results);
}

// --- Generator z systemem Chunking ---
async function startGeneration() {
  if (isGenerating) return;
  const provider = UI.provider.value;
  const modelBp = UI.modelSelectBp.value; // Model dla blueprintów
  const modelQ = UI.modelSelectQ.value; // Model dla pytań
  const key = UI.apiKey.value.trim();
  const config = PROVIDERS[provider];

  if (config.needsKey && !key)
    return showNotification(translations.gen_api_key_required[currentLanguage], true);

  const activeCategories = getActiveCategories();
  if (activeCategories.length === 0 || activeCategories.some((c) => !c.name))
    return showNotification(translations.gen_fill_categories[currentLanguage], true);

  const countPerCat = parseInt(UI.qPerCategory.value) || 5;
  const batchSize = Math.max(1, parseInt(UI.batchSize.value) || 1);
  const concurrencyLimit = Math.max(1, parseInt(UI.concurrencyLimit.value) || 4);
  const lang = UI.dbLang.value,
    diff = UI.difficulty.value,
    theme = UI.theme.value.trim();

  isGenerating = true;
  abortGenController = new AbortController();
  UI.startBtn.classList.add('hidden');
  UI.stopBtn.classList.remove('hidden');
  UI.stopBtn.disabled = false;
  UI.progressPanel.classList.remove('hidden');
  UI.logs.innerHTML = '';

  let totalGeneratedCount = 0;
  const totalQuestionsTarget = activeCategories.length * countPerCat * (lang === 'both' ? 2 : 1);

  try {
    const categoryBlueprints = [];

    // Phase 1: Generate blueprints for all categories concurrently
    logConsole(
      currentLanguage === 'pl'
        ? `Rozpoczynanie generowania tematów (współbieżność: ${concurrencyLimit})...`
        : `Starting blueprint generation (concurrency: ${concurrencyLimit})...`
    );

    await runWithConcurrency(concurrencyLimit, activeCategories, async (category) => {
      if (abortGenController.signal.aborted) return;
      logConsole(
        `${currentLanguage === 'pl' ? 'Generowanie tematów dla:' : 'Generating blueprints for:'} "${category.name}"...`
      );
      UI.taskStatus.textContent = `${currentLanguage === 'pl' ? 'Analiza dla' : 'Analysis for'} "${category.name}"...`;

      let allBlueprints = [];
      let remaining = countPerCat;
      const MAX_CHUNK = 200;
      const usedTargets = [];
      const bpLang = lang === 'both' ? 'pl' : lang;
      const bpPromptData = promptsConfig.generate_blueprints[bpLang];

      while (remaining > 0 && !abortGenController.signal.aborted) {
        const chunk = Math.min(remaining, MAX_CHUNK);
        const bpSystem =
          bpPromptData.system +
          '\n' +
          bpPromptData.instruction.join('\n').replace(/{count}/g, chunk);
        const bpPrompt = bpPromptData.task_template
          .replace('{category}', category.name)
          .replace('{theme}', theme || 'brak')
          .replace('{count}', chunk)
          .replace('{used_targets}', usedTargets.join(', '));

        try {
          const res = await callLLM(
            provider,
            modelBp,
            bpSystem,
            bpPrompt,
            abortGenController.signal
          );
          if (!res.topics || res.topics.length === 0) break;
          allBlueprints.push(...res.topics);
          res.topics.forEach((t) => usedTargets.push(t.target_answer));
          remaining -= res.topics.length;
        } catch (err) {
          logConsole(
            `${currentLanguage === 'pl' ? 'Błąd pobierania tematów dla' : 'Error fetching blueprints for'} "${category.name}": ${err.message}`
          );
          break;
        }
      }

      categoryBlueprints.push({
        category,
        blueprints: allBlueprints.slice(0, countPerCat),
      });
    });

    if (abortGenController.signal.aborted) return;

    // Phase 2: Flatten all question generation tasks
    const tasks = [];
    categoryBlueprints.forEach(({ category, blueprints }) => {
      if (batchSize <= 1) {
        blueprints.forEach((blueprint, qIdx) => {
          tasks.push({
            type: 'single',
            category,
            blueprint,
            qIdx,
            total: blueprints.length,
          });
        });
      } else {
        for (let bStart = 0; bStart < blueprints.length; bStart += batchSize) {
          const chunk = blueprints.slice(bStart, bStart + batchSize);
          tasks.push({
            type: 'batch',
            category,
            chunk,
            batchNum: Math.floor(bStart / batchSize) + 1,
            totalBatches: Math.ceil(blueprints.length / batchSize),
          });
        }
      }
    });

    // Phase 3: Run all question tasks concurrently
    logConsole(
      currentLanguage === 'pl'
        ? `Rozpoczynanie generowania pytań (współbieżność: ${concurrencyLimit})...`
        : `Starting question generation (concurrency: ${concurrencyLimit})...`
    );

    const qPromptData = promptsConfig.generate_question_from_blueprint[lang];
    const qSystem = qPromptData
      ? qPromptData.persona + '\n' + qPromptData.static_instructions.join('\n')
      : '';

    const batchPromptData = promptsConfig.generate_questions_batch[lang];
    const batchSystem = batchPromptData
      ? batchPromptData.persona + '\n' + batchPromptData.static_instructions.join('\n')
      : '';

    await runWithConcurrency(concurrencyLimit, tasks, async (task) => {
      if (abortGenController.signal.aborted) return;

      if (task.type === 'single') {
        const qPrompt = qPromptData.task_template
          .replace('{category}', task.category.name)
          .replace('{subcategory}', task.blueprint.subcategory || 'Ogólne')
          .replace('{modifier}', task.blueprint.modifier || 'Fakt')
          .replace('{target_answer}', task.blueprint.target_answer || 'ciekawostka')
          .replace('{knowledge_level}', diff);

        try {
          const qData = await callLLM(
            provider,
            modelQ,
            qSystem,
            qPrompt,
            abortGenController.signal
          );

          if (lang === 'both') {
            generatedQuestions.push({
              id: newQuestionId(),
              language: 'pl',
              category: task.category.name,
              subcategory: task.blueprint.subcategory || '',
              question: qData.question_pl,
              options: qData.options_pl.slice(0, 4),
              answer: qData.answer_pl,
              explanation_correct: qData.explanation_correct_pl || '',
              explanation_incorrect: qData.explanation_incorrect_pl || '',
            });
            generatedQuestions.push({
              id: newQuestionId(),
              language: 'en',
              category: task.category.name,
              subcategory: task.blueprint.subcategory || '',
              question: qData.question_en,
              options: qData.options_en.slice(0, 4),
              answer: qData.answer_en,
              explanation_correct: qData.explanation_correct_en || '',
              explanation_incorrect: qData.explanation_incorrect_en || '',
            });
            totalGeneratedCount += 2;
          } else {
            generatedQuestions.push({
              id: newQuestionId(),
              language: lang,
              category: task.category.name,
              subcategory: task.blueprint.subcategory || '',
              question: qData.question,
              options: qData.options.slice(0, 4),
              answer: qData.answer,
              explanation_correct: qData.explanation_correct || '',
              explanation_incorrect: qData.explanation_incorrect || '',
            });
            totalGeneratedCount++;
          }
          logConsole(
            currentLanguage === 'pl'
              ? `Wygenerowano pytanie dla: "${task.category.name}"`
              : `Generated question for: "${task.category.name}"`
          );
        } catch (err) {
          logConsole(
            currentLanguage === 'pl'
              ? `Błąd generowania pytania dla "${task.category.name}": ${err.message}`
              : `Error generating question for "${task.category.name}": ${err.message}`
          );
        }
      } else {
        const blueprintsJson = JSON.stringify(task.chunk, null, 2);
        const batchPrompt = batchPromptData.task_template
          .replace('{category}', task.category.name)
          .replace('{knowledge_level}', diff)
          .replace('{blueprints_json}', blueprintsJson);

        try {
          const batchResult = await callLLM(
            provider,
            modelQ,
            batchSystem,
            batchPrompt,
            abortGenController.signal
          );
          const questions = Array.isArray(batchResult?.questions) ? batchResult.questions : [];

          for (let qi = 0; qi < questions.length; qi++) {
            const qData = questions[qi];
            const blueprint = task.chunk[qi] || task.chunk[0];

            if (lang === 'both') {
              if (!qData?.question_pl || !qData?.answer_pl || !Array.isArray(qData?.options_pl)) {
                continue;
              }
              generatedQuestions.push({
                id: newQuestionId(),
                language: 'pl',
                category: task.category.name,
                subcategory: qData.subcategory_pl || blueprint?.subcategory || '',
                question: qData.question_pl,
                options: qData.options_pl.slice(0, 4),
                answer: qData.answer_pl,
                explanation_correct: qData.explanation_correct_pl || '',
                explanation_incorrect: qData.explanation_incorrect_pl || '',
              });
              generatedQuestions.push({
                id: newQuestionId(),
                language: 'en',
                category: task.category.name,
                subcategory: qData.subcategory_en || blueprint?.subcategory || '',
                question: qData.question_en,
                options: qData.options_en.slice(0, 4),
                answer: qData.answer_en,
                explanation_correct: qData.explanation_correct_en || '',
                explanation_incorrect: qData.explanation_incorrect_en || '',
              });
              totalGeneratedCount += 2;
            } else {
              if (!qData?.question || !qData?.answer || !Array.isArray(qData?.options)) {
                continue;
              }
              generatedQuestions.push({
                id: newQuestionId(),
                language: lang,
                category: task.category.name,
                subcategory: qData.subcategory || blueprint?.subcategory || '',
                question: qData.question,
                options: qData.options.slice(0, 4),
                answer: qData.answer,
                explanation_correct: qData.explanation_correct || '',
                explanation_incorrect: qData.explanation_incorrect || '',
              });
              totalGeneratedCount++;
            }
          }
          logConsole(
            `Batch ${task.batchNum} dla "${task.category.name}": ${currentLanguage === 'pl' ? 'zakończono' : 'finished'}`
          );
        } catch (err) {
          logConsole(
            `Batch ${task.batchNum}: ${currentLanguage === 'pl' ? 'błąd' : 'error'} (${err.message}) — pomijam.`
          );
        }
      }

      // Update UI Progress dynamically
      const pct = Math.round((totalGeneratedCount / totalQuestionsTarget) * 100);
      UI.progressBar.style.width = `${pct}%`;
      UI.progressPct.textContent = `${pct}%`;
      UI.progressCounts.textContent = translations.gen_progress_counts[currentLanguage].replace(
        '{count}',
        totalGeneratedCount
      );
      UI.taskStatus.textContent =
        currentLanguage === 'pl'
          ? `Generowanie... (${totalGeneratedCount}/${totalQuestionsTarget})`
          : `Generating... (${totalGeneratedCount}/${totalQuestionsTarget})`;
      updateTable();
      await delay(100);
    });

    showNotification(
      abortGenController.signal.aborted
        ? translations.gen_stopped[currentLanguage]
        : translations.gen_finished[currentLanguage]
    );
  } catch {
    showNotification(translations.gen_error[currentLanguage], true);
  } finally {
    isGenerating = false;
    UI.startBtn.classList.remove('hidden');
    UI.stopBtn.classList.add('hidden');
  }
}

function stopGeneration() {
  if (abortGenController) {
    abortGenController.abort();
    UI.stopBtn.disabled = true;
  }
}

// --- CMS: Zarządzanie Tablicą, Wyszukiwaniem i Edycją ---
function updateTable() {
  if (generatedQuestions.length === 0) {
    UI.reviewPanel.classList.add('hidden');
    return;
  }
  UI.reviewPanel.classList.remove('hidden');

  // Aktualizuj listę kategorii w filtrze
  const uniqueCats = [...new Set(generatedQuestions.map((q) => q.category))].sort();
  const currentFilter = UI.filterCat.value;
  UI.filterCat.innerHTML = `<option value="ALL">${translations.gen_filter_all_cats[currentLanguage]}</option>`;
  uniqueCats.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    if (c === currentFilter) opt.selected = true;
    UI.filterCat.appendChild(opt);
  });

  // Filtrowanie
  const term = UI.searchInput.value.toLowerCase().trim();
  const activeFilter = UI.filterCat.value;
  const activeLang = UI.filterLang ? UI.filterLang.value : 'ALL';

  let filtered = generatedQuestions;
  if (activeFilter !== 'ALL') filtered = filtered.filter((q) => q.category === activeFilter);
  if (activeLang !== 'ALL') filtered = filtered.filter((q) => (q.language || 'pl') === activeLang);
  if (term) {
    filtered = filtered.filter(
      (q) =>
        q.question.toLowerCase().includes(term) ||
        q.answer.toLowerCase().includes(term) ||
        q.options.some((o) => o.toLowerCase().includes(term))
    );
  }

  UI.totalGenCount.textContent = `${filtered.length} (${currentLanguage === 'pl' ? 'Z puli' : 'From pool'}: ${generatedQuestions.length})`;
  UI.tableBody.innerHTML = '';

  filtered.forEach((q) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-800 transition-colors group border-b border-slate-800';
    tr.innerHTML = `
            <td class="px-4 py-3 text-xs font-semibold text-indigo-400">
                ${escapeHtml(q.category)}<br>
                <span class="text-[10px] text-gray-500 font-normal">${escapeHtml(q.subcategory)}</span>
                <span class="ml-1 text-[9px] bg-slate-800 text-slate-400 px-1 py-0.5 rounded font-mono uppercase">${escapeHtml(q.language || 'pl')}</span>
            </td>
            <td class="px-4 py-3 text-sm text-white font-medium max-w-md">${escapeHtml(q.question)}</td>
            <td class="px-4 py-3 text-xs">
                <div class="text-green-400 font-bold mb-1">${escapeHtml(q.answer)}</div>
                <div class="text-[10px] text-gray-500 leading-tight">${currentLanguage === 'pl' ? 'Złe' : 'Incorrect'}: ${escapeHtml(q.options.filter((o) => o !== q.answer).join(', '))}</div>
            </td>
            <td class="px-4 py-3 text-center whitespace-nowrap">
                <div class="flex gap-1 justify-center">
                    <button class="edit-btn bg-slate-700 hover:bg-slate-600 text-white px-2 py-1 rounded text-xs transition-colors" data-id="${escapeHtml(q.id)}">✏️ ${currentLanguage === 'pl' ? 'Edytuj' : 'Edit'}</button>
                    <button class="del-btn bg-red-950 hover:bg-red-900 border border-red-800 text-red-400 px-2 py-1 rounded text-xs transition-colors" data-id="${escapeHtml(q.id)}">🗑️</button>
                </div>
            </td>
            <td class="px-2 py-3 text-center text-lg">${q.explanation_correct || q.explanation_incorrect ? '💡' : ''}</td>
        `;
    tr.querySelector('.edit-btn').addEventListener('click', () => openModal(q.id));
    tr.querySelector('.del-btn').addEventListener('click', () => {
      generatedQuestions = generatedQuestions.filter((x) => x.id !== q.id);
      updateTable();
    });
    UI.tableBody.appendChild(tr);
  });

  // Refresh Category Export Buttons
  if (UI.categoryDownloadsGrid) {
    UI.categoryDownloadsGrid.innerHTML = '';
    uniqueCats.forEach((catName) => {
      const catQuestions = generatedQuestions.filter((q) => q.category === catName);
      const filteredCatQs =
        activeLang === 'ALL'
          ? catQuestions
          : catQuestions.filter((q) => (q.language || 'pl') === activeLang);
      if (filteredCatQs.length === 0) return;

      const count = filteredCatQs.length;
      const card = document.createElement('div');
      card.className =
        'flex items-center justify-between bg-slate-900 border border-slate-800 p-2.5 rounded-lg text-xs gap-2';
      card.innerHTML = `
                <div class="flex-grow min-w-0">
                    <div class="font-bold text-white truncate">${escapeHtml(catName)}</div>
                    <div class="text-[10px] text-gray-400">${currentLanguage === 'pl' ? 'Pytań' : 'Questions'}: ${count}</div>
                </div>
                <div class="flex gap-1.5">
                    <button class="save-cat-btn bg-emerald-700 hover:bg-emerald-600 px-2 py-1 rounded text-white">💾</button>
                    <button class="export-cat-btn bg-indigo-600 hover:bg-indigo-700 px-2 py-1 rounded text-white">📥</button>
                </div>
            `;
      card
        .querySelector('.save-cat-btn')
        .addEventListener('click', () => saveCategoryToDirectory(catName));
      card
        .querySelector('.export-cat-btn')
        .addEventListener('click', () => exportCategory(catName));
      UI.categoryDownloadsGrid.appendChild(card);
    });
  }
}

// --- CRUD Modal ---
function openModal(id = null) {
  currentEditId = id;
  if (id) {
    const q = generatedQuestions.find((x) => x.id === id);
    if (!q) return;
    UI.modalTitle.textContent = translations.gen_modal_edit_title[currentLanguage];
    UI.mCat.value = q.category;
    UI.mSubcat.value = q.subcategory || '';
    UI.mLang.value = q.language || 'pl';
    UI.mQ.value = q.question;

    // Bezpieczne wstawienie 4 opcji (uzupełnienie pustych, jeśli jest mniej)
    const opts = [...q.options];
    while (opts.length < 4) opts.push('');

    UI.mO1.value = opts[0];
    UI.mO2.value = opts[1];
    UI.mO3.value = opts[2];
    UI.mO4.value = opts[3];

    // Zaznacz prawidłową (szuka indexu)
    let correctIdx = opts.indexOf(q.answer);
    if (correctIdx === -1) correctIdx = 0; // fallback
    UI.mAns.value = (correctIdx + 1).toString();

    UI.mExpC.value = q.explanation_correct || '';
    UI.mExpI.value = q.explanation_incorrect || '';
  } else {
    UI.modalTitle.textContent = translations.gen_modal_new_title[currentLanguage];
    // Pre-fill categories from active filter or inputs
    UI.mCat.value = UI.filterCat.value !== 'ALL' ? UI.filterCat.value : '';
    UI.mSubcat.value = '';
    UI.mLang.value = UI.dbLang.value || 'pl';
    UI.mQ.value = '';
    UI.mO1.value = '';
    UI.mO2.value = '';
    UI.mO3.value = '';
    UI.mO4.value = '';
    UI.mAns.value = '1';
    UI.mExpC.value = '';
    UI.mExpI.value = '';
  }

  UI.modalOverlay.classList.remove('hidden');
  // Małe opóźnienie dla animacji w Tailwind
  setTimeout(() => {
    UI.modalOverlay.classList.remove('opacity-0');
    UI.modalContent.classList.remove('scale-95');
  }, 10);
}

function closeModal() {
  UI.modalOverlay.classList.add('opacity-0');
  UI.modalContent.classList.add('scale-95');
  setTimeout(() => UI.modalOverlay.classList.add('hidden'), 200);
}

function saveModal() {
  const cat = UI.mCat.value.trim();
  const qText = UI.mQ.value.trim();
  const o1 = UI.mO1.value.trim(),
    o2 = UI.mO2.value.trim(),
    o3 = UI.mO3.value.trim(),
    o4 = UI.mO4.value.trim();

  if (!cat || !qText || !o1 || !o2 || !o3 || !o4) {
    return showNotification(translations.gen_fill_required[currentLanguage], true);
  }

  const opts = [o1, o2, o3, o4];
  const ansIdx = parseInt(UI.mAns.value) - 1;
  const answer = opts[ansIdx];

  const newData = {
    category: cat,
    subcategory: UI.mSubcat.value.trim(),
    language: UI.mLang.value,
    question: qText,
    options: opts,
    answer: answer,
    explanation_correct: UI.mExpC.value.trim(),
    explanation_incorrect: UI.mExpI.value.trim(),
  };

  if (currentEditId) {
    const idx = generatedQuestions.findIndex((x) => x.id === currentEditId);
    if (idx !== -1) {
      const previous = generatedQuestions[idx];
      const moved = previous.category !== cat || previous.language !== newData.language;
      generatedQuestions[idx] = {
        ...previous,
        ...(moved && { sourcePack: undefined, sourceCategory: undefined }),
        ...newData,
      };
    }
    showNotification(translations.gen_question_updated[currentLanguage]);
  } else {
    newData.id = newQuestionId();
    generatedQuestions.push(newData);
    showNotification(translations.gen_question_added[currentLanguage]);
  }

  updateTable();
  closeModal();
}

// --- CMS: Eksport & Zapis ---
export function buildCategoryObjects(catName, lang, {
  questions = generatedQuestions,
  includeWholePacks = false,
} = {}) {
  const categoryQuestions = questions.filter((q) => q.category === catName);
  const sourceKey = (source) =>
    JSON.stringify([source.filename, source.metadata.id, source.revision]);
  const sourcesByLanguage = new Map();
  for (const q of categoryQuestions) {
    if (!q.sourcePack) continue;
    const language = q.sourcePack.metadata.language || q.language || 'pl';
    const sources = sourcesByLanguage.get(language) || new Map();
    sources.set(sourceKey(q.sourcePack), q.sourcePack);
    sourcesByLanguage.set(language, sources);
  }

  const groups = new Map();
  for (const q of categoryQuestions) {
    const language = q.language || 'pl';
    const matchesLanguage = lang === 'ALL' || lang === language;
    if (!matchesLanguage && !includeWholePacks) continue;
    const sources = sourcesByLanguage.get(language);
    const source = q.sourcePack || (sources?.size === 1 ? sources.values().next().value : null);
    const key = source ? sourceKey(source) : language;
    if (!groups.has(key)) {
      const id = source?.metadata.id || slugify(catName) + '_' + language;
      groups.set(key, {
        filename: source?.filename || id + '.json',
        source,
        matchesLanguage: false,
        data: {
          ...(source?.metadata || {
            id,
            name: catName,
            language,
            description:
              currentLanguage === 'pl'
                ? 'Baza wyeksportowana z edytora'
                : 'Database exported from editor',
            created_at: new Date().toISOString(),
          }),
          questions: [],
        },
      });
    }
    const group = groups.get(key);
    group.matchesLanguage ||= matchesLanguage;
    group.data.questions.push(exportQuestion(q));
  }
  return [...groups.values()].filter((group) => group.matchesLanguage).map(
    ({ matchesLanguage: _matchesLanguage, ...pack }) => {
      pack.data.question_count = pack.data.questions.length;
      return pack;
    }
  );
}

function slugify(t) {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s-]+/g, '_');
}

const savedPackRevisions = new Map();
let categoryWrite = Promise.resolve();

export function writeCategoryFile(handle, pack) {
  const write = categoryWrite.then(() => writeCategoryRevision(handle, pack));
  categoryWrite = write.catch(() => {});
  return write;
}

async function writeCategoryRevision(handle, { data, source }) {
  const revision = source?.revision;
  const identity = JSON.stringify([data.id, data.name, data.language, revision]);
  const sameEntry = (other) => handle === other || handle.isSameEntry?.(other);
  const filename = handle.name || data.id;
  const revisions = savedPackRevisions.get(filename) || [];
  let saved;
  for (const candidate of revisions) {
    if (await sameEntry(candidate.handle)) {
      saved = candidate;
      break;
    }
  }
  const previous = await (await handle.getFile()).text();
  const previousHash = await contentHash(previous);
  const conflict = () => new Error(currentLanguage === 'pl'
    ? 'Plik ma inną wersję niż otwarta paczka. Wyeksportuj kopię lub wczytaj aktualny plik w nowej sesji.'
    : 'The file differs from the open pack. Export a copy or load the current file in a new session.');
  const isOriginalFile = source?.handle && await sameEntry(source.handle);
  const expectedHash = saved?.identity === identity ? saved.hash : revision;
  if ((previous || saved || isOriginalFile) && previousHash !== expectedHash) {
    throw conflict();
  }
  if (previous) requireExistingIds(JSON.parse(previous), data);
  const contents = JSON.stringify(data, null, 2);
  const hash = await contentHash(contents);
  const writer = await handle.createWritable({ mode: 'exclusive' });
  try {
    await writer.write(contents);
    if (await (await handle.getFile()).text() !== previous) throw conflict();
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
  if (saved) {
    Object.assign(saved, { identity, hash });
  } else {
    revisions.push({ handle, identity, hash });
    savedPackRevisions.set(filename, revisions);
  }
}

async function saveCategoryToDirectory(catName, dirHandle = null, language = null) {
  const activeLang = language || UI.filterLang?.value || 'ALL';
  const objects = buildCategoryObjects(catName, activeLang, { includeWholePacks: true });
  if (!objects.length) return null;
  const dir = dirHandle || openedDirHandle;
  try {
    const names = new Set(objects.map(({ filename }) => filename.normalize('NFC').toLowerCase()));
    if (names.size !== objects.length) {
      throw new Error(currentLanguage === 'pl'
        ? 'Kilka paczek ma tę samą nazwę pliku. Zmień nazwę paczki lub wyeksportuj ZIP.'
        : 'Several packs share a filename. Rename a pack or export a ZIP.');
    }
    for (const pack of objects) {
      const { filename, data } = pack;
      if (dir) {
        const handle = await dir.getFileHandle(filename, { create: true });
        await writeCategoryFile(handle, pack);
      } else if (window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ accept: { 'application/json': ['.json'] } }],
        });
        await writeCategoryFile(handle, pack);
      } else downloadCategory(filename, data);
      showNotification(translations.gen_saved_file[currentLanguage].replace('{file}', filename));
    }
    return true;
  } catch (error) {
    if (error.name !== 'AbortError') {
      showNotification(translations.gen_save_error[currentLanguage] + ' ' + error.message, true);
    }
    return false;
  }
}

async function saveCategoriesToDirectory() {
  let dir = openedDirHandle;
  if (!dir && window.showDirectoryPicker) {
    try {
      dir = openedDirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    } catch {
      return;
    }
  }
  const activeLang = UI.filterLang ? UI.filterLang.value : 'ALL';
  let filteredQuestions = generatedQuestions;
  if (activeLang !== 'ALL') {
    filteredQuestions = generatedQuestions.filter((q) => (q.language || 'pl') === activeLang);
  }
  const cats = [...new Set(filteredQuestions.map((q) => q.category))];
  for (const c of cats) await saveCategoryToDirectory(c, dir);
}

function downloadCategory(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function exportCategory(catName) {
  for (const { filename, data } of buildCategoryObjects(catName, UI.filterLang?.value || 'ALL')) {
    downloadCategory(filename, data);
  }
}

export function assignArchiveFilenames(packs) {
  const filenameKey = (name) => name.normalize('NFC').toLowerCase();
  const reserved = new Set(packs.map(({ filename }) => filenameKey(filename)));
  const used = new Set();

  return packs.map((pack) => {
    const { filename } = pack;
    if (!used.has(filenameKey(filename))) {
      used.add(filenameKey(filename));
      return pack;
    }

    const dot = filename.lastIndexOf('.');
    const stem = dot === -1 ? filename : filename.slice(0, dot);
    const extension = dot === -1 ? '' : filename.slice(dot);
    let suffix = 2;
    let uniqueName = `${stem}_${suffix}${extension}`;
    while (reserved.has(filenameKey(uniqueName))) {
      suffix++;
      uniqueName = `${stem}_${suffix}${extension}`;
    }
    reserved.add(filenameKey(uniqueName));
    used.add(filenameKey(uniqueName));
    return { ...pack, filename: uniqueName };
  });
}

async function exportAllCategories() {
  if (generatedQuestions.length === 0) {
    return showNotification(translations.gen_no_questions_export[currentLanguage], true);
  }

  const activeLang = UI.filterLang ? UI.filterLang.value : 'ALL';
  let filteredQuestions = generatedQuestions;
  if (activeLang !== 'ALL') {
    filteredQuestions = generatedQuestions.filter((q) => (q.language || 'pl') === activeLang);
  }

  const cats = [...new Set(filteredQuestions.map((q) => q.category))];
  if (cats.length === 0) {
    return showNotification(translations.gen_no_questions_lang[currentLanguage], true);
  }

  if (typeof JSZip === 'undefined') {
    logConsole(
      currentLanguage === 'pl'
        ? 'Brak biblioteki JSZip (CDN). Pobieranie sekwencyjne...'
        : 'JSZip library missing (CDN). Downloading sequentially...'
    );
    for (let i = 0; i < cats.length; i++) {
      exportCategory(cats[i]);
      await delay(300);
    }
    return;
  }

  try {
    const zip = new JSZip();
    const packs = cats.flatMap((catName) => buildCategoryObjects(catName, activeLang));
    for (const { filename, data } of assignArchiveFilenames(packs)) {
      zip.file(filename, JSON.stringify(data, null, 2));
    }

    const content = await zip.generateAsync({ type: 'blob' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(content);
    const langSuffix = activeLang !== 'ALL' ? activeLang : UI.dbLang.value;
    link.download = `trivia_database_${langSuffix}_${Date.now()}.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification(translations.gen_zip_success[currentLanguage]);
  } catch (err) {
    showNotification(
      translations.gen_zip_error[currentLanguage].replace('{error}', err.message),
      true
    );
  }
}

// --- Algorytmy weryfikacji spoilerów (Levenshtein & Prefix) ---
function cleanTextForLevenshtein(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // usuwanie polskich znaków diakrytycznych
    .replace(/[.,#!$%^&*;:{}=\-_`~()?"']/g, '')
    .replace(/\//g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getLevenshteinDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    const charA = a[i - 1];
    for (let j = 1; j <= b.length; j++) {
      const cost = charA === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function longestCommonPrefixLength(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) {
    i++;
  }
  return i;
}

function findSpoilerInQuestion(question, answer, options = []) {
  const cleanQ = cleanTextForLevenshtein(question);
  const cleanA = cleanTextForLevenshtein(answer);
  if (!cleanA || !cleanQ)
    return { hasSpoiler: false, minDistance: Infinity, matchWord: '', method: '' };

  const wordsQ = cleanQ.split(' ');
  const wordsA = cleanA.split(' ');
  const n = wordsA.length;

  let minDistance = Infinity;
  let matchWord = '';
  let method = '';

  // 1. Sprawdź n-gramy o długości słów odpowiedzi
  for (let i = 0; i <= wordsQ.length - n; i++) {
    const subPhrase = wordsQ.slice(i, i + n).join(' ');
    const dist = getLevenshteinDistance(cleanA, subPhrase);
    if (dist < minDistance) {
      minDistance = dist;
      matchWord = subPhrase;
      method = 'levenshtein';
    }
  }

  let isSpoiler = false;
  const len = cleanA.length;

  if (minDistance === 0) {
    isSpoiler = true;
  } else if (len >= 4 && len <= 6 && minDistance <= 1) {
    isSpoiler = true;
  } else if (len > 6 && minDistance <= 2) {
    isSpoiler = true;
  }

  // 2. Jeśli odpowiedź jest wielowyrazowa, sprawdź pojedyncze słowa
  const blacklist = new Set([
    'styl',
    'style',
    'wiek',
    'wieku',
    'roku',
    'rok',
    'lata',
    'lat',
    'dzielo',
    'dziela',
    'autor',
    'autora',
    'miasto',
    'miasta',
    'panstwo',
    'panstwa',
    'rzeka',
    'rzeki',
    'morze',
    'morza',
    'gora',
    'gory',
    'kraj',
    'kraju',
    'jezyk',
    'jezyka',
    'imie',
    'imienia',
    'nazwisko',
    'nazwiska',
    'teoria',
    'teorii',
    'prawo',
    'prawa',
    'zasada',
    'zasady',
    'wojna',
    'wojny',
    'bitwa',
    'bitwy',
    'krol',
    'krola',
    'cesarz',
    'cesarza',
    'prezydent',
    'prezydenta',
    'year',
    'years',
    'century',
    'centuries',
    'king',
    'queen',
    'president',
    'author',
    'book',
    'river',
    'mountain',
    'country',
    'state',
    'city',
    'town',
    'lake',
    'sea',
    'ocean',
    'theory',
    'law',
    'rule',
    'war',
    'battle',
    'name',
  ]);

  if (!isSpoiler && wordsA.length > 1) {
    for (const wordA of wordsA) {
      if (wordA.length <= 3 || blacklist.has(wordA)) continue;
      for (const wordQ of wordsQ) {
        const dist = getLevenshteinDistance(wordA, wordQ);
        if (dist <= (wordA.length > 6 ? 2 : 1)) {
          isSpoiler = true;
          minDistance = dist;
          matchWord = wordQ;
          method = 'levenshtein_multi';
          break;
        }
      }
      if (isSpoiler) break;
    }
  }

  // 3. Prefiksy / LCP (przydatne przy odmianie np. Polska -> polskiego)
  if (!isSpoiler) {
    for (const wordQ of wordsQ) {
      if (!blacklist.has(cleanA)) {
        const lcpLen = longestCommonPrefixLength(cleanA, wordQ);
        if (lcpLen >= 4 && lcpLen >= cleanA.length - 2) {
          isSpoiler = true;
          minDistance = getLevenshteinDistance(cleanA, wordQ);
          matchWord = wordQ;
          method = 'prefix';
          break;
        }
      }
      if (wordsA.length > 1) {
        for (const wordA of wordsA) {
          if (wordA.length <= 3 || blacklist.has(wordA)) continue;
          const partLcpLen = longestCommonPrefixLength(wordA, wordQ);
          if (partLcpLen >= 4 && partLcpLen >= wordA.length - 2) {
            isSpoiler = true;
            minDistance = getLevenshteinDistance(wordA, wordQ);
            matchWord = wordQ;
            method = 'prefix_multi';
            break;
          }
        }
        if (isSpoiler) break;
      }
    }
  }

  if (isSpoiler && options && options.length > 0) {
    const distractors = options.filter((opt) => opt !== answer);
    let matchInDistractors = false;
    for (const distractor of distractors) {
      const cleanD = cleanTextForLevenshtein(distractor);
      if (!cleanD) continue;

      const lenD = cleanD.length;
      const distD = getLevenshteinDistance(cleanD, matchWord);
      if (distD === 0 || (lenD >= 4 && lenD <= 6 && distD <= 1) || (lenD > 6 && distD <= 2)) {
        matchInDistractors = true;
        break;
      }

      const wordsD = cleanD.split(' ');
      if (wordsD.length > 1) {
        for (const wordD of wordsD) {
          if (wordD.length <= 3 || blacklist.has(wordD)) continue;
          const distW = getLevenshteinDistance(wordD, matchWord);
          if (distW <= (wordD.length > 6 ? 2 : 1)) {
            matchInDistractors = true;
            break;
          }
        }
        if (matchInDistractors) break;
      }

      if (!blacklist.has(cleanD)) {
        const lcpLen = longestCommonPrefixLength(cleanD, matchWord);
        if (lcpLen >= 4 && lcpLen >= cleanD.length - 2) {
          matchInDistractors = true;
          break;
        }
      }

      if (wordsD.length > 1) {
        for (const wordD of wordsD) {
          if (wordD.length <= 3 || blacklist.has(wordD)) continue;
          const partLcpLen = longestCommonPrefixLength(wordD, matchWord);
          if (partLcpLen >= 4 && partLcpLen >= wordD.length - 2) {
            matchInDistractors = true;
            break;
          }
        }
        if (matchInDistractors) break;
      }
    }
    if (matchInDistractors) {
      isSpoiler = false;
    }
  }

  return {
    hasSpoiler: isSpoiler,
    minDistance,
    matchWord,
    method,
  };
}

// --- Kontroler Modalu Spoilerów ---
function openSpoilerModal() {
  activeSpoilers = [];

  generatedQuestions.forEach((q) => {
    const check = findSpoilerInQuestion(q.question, q.answer, q.options);
    if (check.hasSpoiler) {
      activeSpoilers.push({
        questionObj: q,
        matchInfo: check,
        status: 'pending',
        newQuestionText: q.question,
        newAnswerText: q.answer,
        newOptions: [...q.options],
        explanationCorrect: q.explanation_correct || '',
        explanationIncorrect: q.explanation_incorrect || '',
      });
    }
  });

  renderSpoilersTable();

  UI.spoilerModal.classList.remove('hidden');
  setTimeout(() => {
    UI.spoilerModal.classList.remove('opacity-0');
    UI.spoilerModalContent.classList.remove('scale-95');
  }, 10);
}

function closeSpoilerModal() {
  UI.spoilerModal.classList.add('opacity-0');
  UI.spoilerModalContent.classList.add('scale-95');
  setTimeout(() => UI.spoilerModal.classList.add('hidden'), 200);
}

function renderSpoilersTable() {
  const selectedLang = UI.spoilerLangFilter ? UI.spoilerLangFilter.value : 'ALL';
  const displayedSpoilers =
    selectedLang === 'ALL'
      ? activeSpoilers
      : activeSpoilers.filter((item) => (item.questionObj.language || 'pl') === selectedLang);

  UI.spoilerCount.textContent = displayedSpoilers.length;
  UI.spoilersTableBody.innerHTML = '';

  if (displayedSpoilers.length === 0) {
    UI.spoilersTableBody.innerHTML = `
            <tr>
                <td colspan="5" class="px-4 py-8 text-center text-gray-500 italic">
                    ${translations.gen_spoiler_none[currentLanguage]}
                </td>
            </tr>
        `;
    UI.autofixAllSpoilersBtn.disabled = true;
    UI.autofixAllSpoilersBtn.classList.add('opacity-50', 'cursor-not-allowed');
    UI.saveAllSpoilersBtn.classList.add('hidden');
    return;
  }

  UI.autofixAllSpoilersBtn.disabled = false;
  UI.autofixAllSpoilersBtn.classList.remove('opacity-50', 'cursor-not-allowed');
  UI.saveAllSpoilersBtn.classList.remove('hidden');

  displayedSpoilers.forEach((item) => {
    const index = activeSpoilers.indexOf(item);
    if (index === -1) return;

    const q = item.questionObj;
    const check = item.matchInfo;
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-800 transition-colors border-b border-slate-800 text-xs';

    let matchLabel = '';
    if (check.method.startsWith('levenshtein')) {
      matchLabel = `<span class="bg-amber-900/40 text-amber-300 px-2 py-0.5 rounded border border-amber-800/40">Levenshtein (${check.minDistance})</span><br><span class="text-[10px] text-gray-500 font-mono">${currentLanguage === 'pl' ? 'wzór' : 'pattern'}: "${escapeHtml(check.matchWord)}"</span>`;
    } else if (check.method.startsWith('prefix')) {
      matchLabel = `<span class="bg-indigo-900/40 text-indigo-300 px-2 py-0.5 rounded border border-indigo-800/40">Prefiks LCP</span><br><span class="text-[10px] text-gray-500 font-mono">${currentLanguage === 'pl' ? 'wzór' : 'pattern'}: "${escapeHtml(check.matchWord)}"</span>`;
    }

    let actionHtml = '';
    let newQuestionInputHtml = '';

    if (item.status === 'loading') {
      actionHtml = `<div class="text-center font-bold text-indigo-400">🤖 ${currentLanguage === 'pl' ? 'Generowanie...' : 'Generating...'}</div>`;
      newQuestionInputHtml = `
                <div class="space-y-2 py-1">
                    <textarea class="w-full px-2 py-1 bg-slate-950 border border-slate-800 text-gray-500 rounded outline-none text-xs" rows="2" readonly disabled>${escapeHtml(item.newQuestionText)}</textarea>
                    <input type="text" class="w-full px-2 py-1 bg-slate-950 border border-slate-800 text-gray-500 rounded outline-none text-xs" readonly disabled value="${escapeHtml(item.newAnswerText)}">
                    <textarea class="w-full px-2 py-1 bg-slate-950 border border-slate-800 text-gray-500 rounded outline-none text-xs" rows="2" readonly disabled>${escapeHtml(item.explanationCorrect)}</textarea>
                    <textarea class="w-full px-2 py-1 bg-slate-950 border border-slate-800 text-gray-500 rounded outline-none text-xs" rows="2" readonly disabled>${escapeHtml(item.explanationIncorrect)}</textarea>
                </div>
            `;
    } else {
      actionHtml = `
                <div class="flex gap-1 justify-center">
                    <button class="ai-fix-btn bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-1 rounded text-[10px] font-semibold transition-colors flex items-center gap-0.5" data-index="${index}">🤖 AI</button>
                    <button class="save-fix-btn bg-emerald-700 hover:bg-emerald-600 text-white px-2 py-1 rounded text-[10px] font-semibold transition-colors" data-index="${index}">💾 ${currentLanguage === 'pl' ? 'Zapisz' : 'Save'}</button>
                    <button class="ignore-fix-btn bg-slate-800 hover:bg-slate-700 text-gray-400 hover:text-white px-2 py-1 rounded text-[10px] transition-colors" data-index="${index}">🗑️</button>
                </div>
            `;
      newQuestionInputHtml = `
                <div class="space-y-2 py-1">
                    <div>
                        <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${currentLanguage === 'pl' ? 'Nowe Pytanie' : 'New Question'}:</label>
                        <textarea class="new-q-textarea w-full px-2 py-1 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none text-xs" rows="2" data-index="${index}">${escapeHtml(item.newQuestionText)}</textarea>
                    </div>
                    <div>
                        <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${currentLanguage === 'pl' ? 'Nowa Odpowiedź' : 'New Answer'}:</label>
                        <input type="text" class="new-ans-input w-full px-2 py-1 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none text-xs" data-index="${index}" value="${escapeHtml(item.newAnswerText)}">
                    </div>
                    <div>
                        <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${translations.gen_modal_explanation_correct[currentLanguage]}:</label>
                        <textarea class="new-exp-c-textarea w-full px-2 py-1 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none text-xs" rows="2" data-index="${index}">${escapeHtml(item.explanationCorrect)}</textarea>
                    </div>
                    <div>
                        <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${translations.gen_modal_explanation_incorrect[currentLanguage]}:</label>
                        <textarea class="new-exp-i-textarea w-full px-2 py-1 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none text-xs" rows="2" data-index="${index}">${escapeHtml(item.explanationIncorrect)}</textarea>
                    </div>
                </div>
            `;
    }

    tr.innerHTML = `
            <td class="px-4 py-3 font-medium text-gray-300 max-w-xs">${escapeHtml(q.question)} <br><span class="text-[10px] text-indigo-400 font-semibold uppercase tracking-wider">[${currentLanguage === 'pl' ? 'Język' : 'Language'}: ${escapeHtml(q.language || 'pl')}]</span></td>
            <td class="px-4 py-3 font-bold text-red-400">${escapeHtml(q.answer)}</td>
            <td class="px-4 py-3">${matchLabel}</td>
            <td class="px-4 py-3">${newQuestionInputHtml}</td>
            <td class="px-4 py-3 text-center">${actionHtml}</td>
        `;

    const txt = tr.querySelector('.new-q-textarea');
    if (txt) {
      txt.addEventListener('input', (e) => {
        item.newQuestionText = e.target.value;
      });
    }

    const ansTxt = tr.querySelector('.new-ans-input');
    if (ansTxt) {
      ansTxt.addEventListener('input', (e) => {
        const oldVal = item.newAnswerText;
        const newVal = e.target.value.trim();
        item.newAnswerText = newVal;

        // Sync correct answer with the options array
        const idx = item.newOptions.indexOf(oldVal);
        if (idx !== -1) {
          item.newOptions[idx] = newVal;
        } else if (!item.newOptions.includes(newVal)) {
          item.newOptions[0] = newVal;
        }
      });
    }

    const expCTxt = tr.querySelector('.new-exp-c-textarea');
    if (expCTxt) {
      expCTxt.addEventListener('input', (e) => {
        item.explanationCorrect = e.target.value;
      });
    }

    const expITxt = tr.querySelector('.new-exp-i-textarea');
    if (expITxt) {
      expITxt.addEventListener('input', (e) => {
        item.explanationIncorrect = e.target.value;
      });
    }

    const aiBtn = tr.querySelector('.ai-fix-btn');
    if (aiBtn) aiBtn.addEventListener('click', () => rewriteSpoilerSingle(index));

    const saveBtn = tr.querySelector('.save-fix-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        const mainIdx = generatedQuestions.findIndex((x) => x.id === q.id);
        if (mainIdx !== -1) {
          generatedQuestions[mainIdx].question = item.newQuestionText;
          generatedQuestions[mainIdx].answer = item.newAnswerText;
          generatedQuestions[mainIdx].options = [...item.newOptions];
          generatedQuestions[mainIdx].explanation_correct = item.explanationCorrect || '';
          generatedQuestions[mainIdx].explanation_incorrect = item.explanationIncorrect || '';
        }
        activeSpoilers.splice(index, 1);
        showNotification(translations.gen_spoilers_saved_single[currentLanguage]);
        renderSpoilersTable();
        updateTable();
      });
    }

    const ignoreBtn = tr.querySelector('.ignore-fix-btn');
    if (ignoreBtn) {
      ignoreBtn.addEventListener('click', () => {
        activeSpoilers.splice(index, 1);
        renderSpoilersTable();
      });
    }

    UI.spoilersTableBody.appendChild(tr);
  });
}

async function rewriteSpoilerSingle(index, skipRender = false) {
  const item = activeSpoilers[index];
  if (!item) return;

  const provider = UI.provider.value;
  const model = UI.modelSelectQ.value;
  const config = PROVIDERS[provider];
  const key = UI.apiKey.value.trim();
  if (config.needsKey && !key)
    return showNotification(translations.gen_api_key_required[currentLanguage], true);

  item.status = 'loading';
  if (!skipRender) renderSpoilersTable();

  try {
    const lang = item.questionObj.language || 'pl';
    const languageName = lang === 'pl' ? 'Polski / Polish' : 'Angielski / English';
    const promptData = promptsConfig.rewrite_question_with_spoiler[lang];
    const system = (promptData.persona + '\n' + promptData.static_instructions.join('\n')).replace(
      /{language}/g,
      languageName
    );
    const prompt = promptData.task_template
      .replace(/{language}/g, languageName)
      .replace('{category}', item.questionObj.category || '')
      .replace('{subcategory}', item.questionObj.subcategory || '')
      .replace('{question}', item.questionObj.question)
      .replace('{answer}', item.questionObj.answer)
      .replace('{options}', JSON.stringify(item.questionObj.options))
      .replace('{explanation_correct}', item.questionObj.explanation_correct || '')
      .replace('{explanation_incorrect}', item.questionObj.explanation_incorrect || '');

    const res = await callLLM(provider, model, system, prompt);
    if (res && res.question) {
      item.newQuestionText = res.question;
      if (res.answer) item.newAnswerText = res.answer;
      if (res.options && Array.isArray(res.options)) item.newOptions = res.options;
      if (res.explanation_correct) item.explanationCorrect = res.explanation_correct;
      if (res.explanation_incorrect) item.explanationIncorrect = res.explanation_incorrect;
      item.status = 'done';
      if (!skipRender) showNotification(translations.gen_spoilers_autofixed[currentLanguage]);
    } else {
      item.status = 'error';
      if (!skipRender)
        showNotification(translations.gen_spoilers_autofix_error[currentLanguage], true);
    }
  } catch (err) {
    item.status = 'error';
    if (!skipRender)
      showNotification(
        translations.gen_spoilers_rewrite_error[currentLanguage].replace('{error}', err.message),
        true
      );
  } finally {
    if (!skipRender) renderSpoilersTable();
  }
}

async function rewriteAllSpoilers() {
  const selectedLang = UI.spoilerLangFilter ? UI.spoilerLangFilter.value : 'ALL';
  const displayedSpoilers =
    selectedLang === 'ALL'
      ? activeSpoilers
      : activeSpoilers.filter((item) => (item.questionObj.language || 'pl') === selectedLang);

  const pendingIndexes = [];
  displayedSpoilers.forEach((item) => {
    const idx = activeSpoilers.indexOf(item);
    if (item.status !== 'done' && idx !== -1) pendingIndexes.push(idx);
  });

  if (pendingIndexes.length === 0) return;

  const provider = UI.provider.value;
  const model = UI.modelSelectQ.value;
  const config = PROVIDERS[provider];
  const key = UI.apiKey.value.trim();
  if (config.needsKey && !key)
    return showNotification(translations.gen_api_key_required[currentLanguage], true);

  UI.autofixAllSpoilersBtn.disabled = true;
  UI.autofixAllSpoilersBtn.textContent =
    currentLanguage === 'pl' ? '⌛ Poprawianie...' : '⌛ Correcting...';

  const BATCH_SIZE = 25;

  // Grupuj według języków
  const pendingByLang = {};
  pendingIndexes.forEach((idx) => {
    const item = activeSpoilers[idx];
    const lang = item.questionObj.language || 'pl';
    if (!pendingByLang[lang]) pendingByLang[lang] = [];
    pendingByLang[lang].push(idx);
  });

  try {
    for (const [groupLang, indexes] of Object.entries(pendingByLang)) {
      const total = indexes.length;
      const languageName = groupLang === 'pl' ? 'Polski / Polish' : 'Angielski / English';
      const promptData = promptsConfig.rewrite_questions_batch[groupLang];
      const system = (
        promptData.persona +
        '\n' +
        promptData.static_instructions.join('\n')
      ).replace(/{language}/g, languageName);

      for (let i = 0; i < indexes.length; i += BATCH_SIZE) {
        const batch = indexes.slice(i, i + BATCH_SIZE);
        const partNum = Math.floor(i / BATCH_SIZE) + 1;
        const totalParts = Math.ceil(total / BATCH_SIZE);

        UI.spoilerStatusMsg.innerHTML = `${currentLanguage === 'pl' ? 'Przepisywanie AI' : 'AI Rewriting'} (${escapeHtml(groupLang.toUpperCase())}): ${currentLanguage === 'pl' ? 'partia' : 'batch'} <span class="font-bold text-indigo-400">${partNum} / ${totalParts}</span> (${batch.length} ${currentLanguage === 'pl' ? 'pyt.' : 'qs'})...`;

        // Ustaw status loading dla całej partii
        batch.forEach((idx) => {
          activeSpoilers[idx].status = 'loading';
        });
        renderSpoilersTable();

        // Przygotuj JSON z partią pytań
        const questionsJsonData = batch.map((idx) => {
          const qObj = activeSpoilers[idx].questionObj;
          return {
            id: qObj.id,
            category: qObj.category,
            subcategory: qObj.subcategory || 'Ogólne',
            question: qObj.question,
            answer: qObj.answer,
            options: qObj.options,
            explanation_correct: qObj.explanation_correct || '',
            explanation_incorrect: qObj.explanation_incorrect || '',
          };
        });

        const firstQ = activeSpoilers[batch[0]].questionObj;
        const prompt = promptData.task_template
          .replace(/{language}/g, languageName)
          .replace('{category}', firstQ.category || 'Różne')
          .replace('{questions_json}', JSON.stringify(questionsJsonData, null, 2));

        try {
          const res = await callLLM(provider, model, system, prompt);
          const responseQuestions = Array.isArray(res?.questions) ? res.questions : [];

          // Przypisz wyniki z powrotem do pytań w partii
          batch.forEach((idx) => {
            const item = activeSpoilers[idx];
            const qObj = item.questionObj;
            const match = responseQuestions.find((r) => r.id === qObj.id);

            if (match && match.question) {
              item.newQuestionText = match.question;
              if (match.answer) item.newAnswerText = match.answer;
              if (match.options && Array.isArray(match.options)) item.newOptions = match.options;
              if (match.explanation_correct) item.explanationCorrect = match.explanation_correct;
              if (match.explanation_incorrect)
                item.explanationIncorrect = match.explanation_incorrect;
              item.status = 'done';
            } else {
              item.status = 'error';
            }
          });
        } catch (err) {
          logConsole(`Błąd partii ${partNum} (${groupLang}): ${err.message}`);
          batch.forEach((idx) => {
            activeSpoilers[idx].status = 'error';
          });
        }

        renderSpoilersTable();

        if (i + BATCH_SIZE < indexes.length) {
          await delay(500); // krótka przerwa między partiami
        }
      }
    }
    UI.spoilerStatusMsg.innerHTML =
      currentLanguage === 'pl'
        ? `Ukończono masowe poprawianie. Zweryfikuj i kliknij <span class="font-bold text-emerald-400">Zapisz wszystkie</span> poniżej lub zapisuj pojedynczo.`
        : `Bulk correcting completed. Verify and click <span class="font-bold text-emerald-400">Save all</span> below or save individually.`;
  } catch {
    showNotification(translations.gen_spoilers_autofix_bulk_error[currentLanguage], true);
  } finally {
    UI.autofixAllSpoilersBtn.disabled = false;
    UI.autofixAllSpoilersBtn.textContent = translations.gen_spoiler_autofix_btn[currentLanguage];
  }
}

function saveAllSpoilersChanges() {
  if (activeSpoilers.length === 0) return;

  let countSaved = 0;
  activeSpoilers.forEach((item) => {
    const q = item.questionObj;
    const mainIdx = generatedQuestions.findIndex((x) => x.id === q.id);
    if (mainIdx !== -1) {
      generatedQuestions[mainIdx].question = item.newQuestionText;
      generatedQuestions[mainIdx].answer = item.newAnswerText;
      generatedQuestions[mainIdx].options = [...item.newOptions];
      generatedQuestions[mainIdx].explanation_correct = item.explanationCorrect || '';
      generatedQuestions[mainIdx].explanation_incorrect = item.explanationIncorrect || '';
      countSaved++;
    }
  });

  activeSpoilers = [];
  showNotification(
    translations.gen_spoilers_saved_all[currentLanguage].replace('{count}', countSaved)
  );
  renderSpoilersTable();
  updateTable();
  closeSpoilerModal();
}

// --- Kompleksowa Weryfikacja Pytań AI ---
function openVerifyModal() {
  if (!isVerifying) {
    activeVerifications = [];
    verificationOutcomes = [];
    incompleteVerificationCount = 0;
  }
  UI.verifyModal.classList.remove('hidden');
  UI.verifyModal.classList.remove('opacity-0');
  UI.verifyModalContent.classList.remove('scale-95');
  if (isVerifying) return;
  UI.verifyList.innerHTML = '';
  UI.verifyList.classList.add('hidden');
  UI.verifyLoading.classList.add('hidden');
  UI.runVerifyBtn.classList.remove('hidden');
  UI.saveAllVerifyBtn.classList.add('hidden');
  UI.nextBatchVerifyBtn.classList.add('hidden');
  UI.verifyStatusMsg.textContent = '';

  if (UI.verifyForceReverify) {
    UI.verifyForceReverify.checked = false;
  }

  // Sync language filter from the main table filter
  const mainFilterLang = UI.filterLang ? UI.filterLang.value : 'ALL';
  if (UI.verifyLangFilter) {
    UI.verifyLangFilter.value = mainFilterLang;
  }

  // Populate category filter dropdown
  const uniqueCats = [...new Set(generatedQuestions.map((q) => q.category))].sort();
  if (UI.verifyCatFilter) {
    const currentVal = UI.verifyCatFilter.value || 'ALL';
    UI.verifyCatFilter.innerHTML = `<option value="ALL">${translations.gen_filter_all_cats[currentLanguage]}</option>`;
    uniqueCats.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      if (c === currentVal) opt.selected = true;
      UI.verifyCatFilter.appendChild(opt);
    });
    // Set to match current main category filter if possible
    const mainFilterCat = UI.filterCat ? UI.filterCat.value : 'ALL';
    if (uniqueCats.includes(mainFilterCat)) {
      UI.verifyCatFilter.value = mainFilterCat;
    }
  }
}

function closeVerifyModal() {
  UI.verifyModal.classList.add('opacity-0');
  UI.verifyModalContent.classList.add('scale-95');
  setTimeout(() => {
    if (UI.verifyModal.classList.contains('opacity-0')) UI.verifyModal.classList.add('hidden');
  }, 200);
}

async function startFullVerification() {
  if (isVerifying) return;
  const provider = UI.provider.value;
  const model = UI.modelSelectQ.value;
  const config = PROVIDERS[provider];
  const key = UI.apiKey.value.trim();

  if (config.needsKey && !key) {
    return showNotification(translations.gen_api_key_required[currentLanguage], true);
  }

  const selectedLang = UI.verifyLangFilter ? UI.verifyLangFilter.value : 'ALL';
  const selectedCat = UI.verifyCatFilter ? UI.verifyCatFilter.value : 'ALL';
  const forceReverify = UI.verifyForceReverify ? UI.verifyForceReverify.checked : false;
  const unverifiedOnly = UI.verifyUnverifiedOnly?.checked && !forceReverify;

  let questionsToVerify = generatedQuestions;

  // Filter by language
  if (selectedLang !== 'ALL') {
    questionsToVerify = questionsToVerify.filter((q) => (q.language || 'pl') === selectedLang);
  }
  // Filter by category
  if (selectedCat !== 'ALL') {
    questionsToVerify = questionsToVerify.filter((q) => q.category === selectedCat);
  }
  // Filter by unverified status if in serial mode
  if (unverifiedOnly) {
    questionsToVerify = questionsToVerify.filter((q) => !currentVerification(q));
  }

  if (questionsToVerify.length === 0) {
    return showNotification(translations.gen_verify_no_questions[currentLanguage], true);
  }

  // Slice to first 500 questions for serial batching
  if (unverifiedOnly) {
    questionsToVerify = questionsToVerify.slice(0, 500);
  }

  // Group questions by language to avoid language confusion
  const groupsByLang = new Map();
  questionsToVerify.forEach((q) => {
    const lang = q.language || 'pl';
    if (!groupsByLang.has(lang)) {
      groupsByLang.set(lang, []);
    }
    groupsByLang.get(lang).push(q);
  });

  const batchSize = 50;
  const batches = [];
  for (const list of groupsByLang.values()) {
    for (let i = 0; i < list.length; i += batchSize) {
      batches.push(list.slice(i, i + batchSize));
    }
  }

  isVerifying = true;
  UI.verifyLoading.classList.remove('hidden');
  UI.verifyList.classList.add('hidden');
  UI.runVerifyBtn.classList.add('hidden');
  UI.saveAllVerifyBtn.classList.add('hidden');
  UI.nextBatchVerifyBtn.classList.add('hidden');
  UI.verifyStatusMsg.textContent = '';
  verificationOutcomes = [];
  incompleteVerificationCount = questionsToVerify.length;

  try {
    for (let b = 0; b < batches.length; b++) {
      const batch = batches[b];
      const simpleBatch = batch.map((q) => ({
        id: q.id,
        category: q.sourceCategory || q.category,
        subcategory: q.subcategory || '',
        language: q.language || 'pl',
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanation_correct: q.explanation_correct || '',
        explanation_incorrect: q.explanation_incorrect || '',
      }));

      // Determine language context for prompt based on batch language
      const batchLang = batch[0].language || 'pl';
      const promptLang = batchLang === 'en' ? 'en' : 'pl';
      const promptData = promptsConfig.verify_questions[promptLang];
      const langName = promptLang === 'pl' ? 'Polski / Polish' : 'Angielski / English';

      const system = (
        promptData.persona +
        '\n' +
        promptData.static_instructions.join('\n')
      ).replace(/{language}/g, langName);
      const prompt = promptData.task_template
        .replace(/{language}/g, langName)
        .replace('{questions_json}', JSON.stringify(simpleBatch, null, 2));

      const res = await callLLM(provider, model, system, prompt);

      const response = verificationResponse(simpleBatch, res);
      incompleteVerificationCount += response.invalid;
      const affected = new Map();
      for (const snapshot of simpleBatch) {
        const result = response.results.get(snapshot.id);
        if (!result) continue;
        const q = generatedQuestions.find((question) => question.id === snapshot.id);
        const fingerprint = questionFingerprint(snapshot);
        if (!q || !(await storeVerification(q, fingerprint, result, model))) continue;
        incompleteVerificationCount--;
        verificationOutcomes.push({ questionObj: q, fingerprint, status: result.status, issues: result.issues });
        activeVerifications = activeVerifications.filter((item) => item.questionObj.id !== q.id);
        affected.set(JSON.stringify([q.category, q.language]), q);
        if (result.status === 'issues_found' && result.suggested) {
          const suggestion = result.suggested;
          activeVerifications.push({
            questionObj: q,
            fingerprint,
            confidence: typeof result.confidence === 'string' ? result.confidence : 'medium',
            issues: result.issues.filter((issue) => typeof issue === 'string'),
            newQuestionText: suggestion.question || q.question,
            newAnswerText: suggestion.answer || q.answer,
            newOptions: Array.isArray(suggestion.options) ? suggestion.options : [...(q.options || [])],
            explanationCorrect: suggestion.explanation_correct || q.explanation_correct || '',
            explanationIncorrect: suggestion.explanation_incorrect || q.explanation_incorrect || '',
          });
        }
      }
      if (openedDirHandle) {
        for (const q of affected.values()) {
          await saveCategoryToDirectory(q.category, openedDirHandle, q.language);
        }
      }
    }

  } catch (err) {
    showNotification(
      translations.gen_verify_analysis_error[currentLanguage].replace('{error}', err.message),
      true
    );
  } finally {
    isVerifying = false;
    UI.runVerifyBtn.classList.remove('hidden');
    UI.verifyLoading.classList.add('hidden');
    renderVerificationList();
  }
}

function verificationStatus(count) {
  const message = translations.gen_verify_status_msg[currentLanguage].replace('{count}', count);
  const incomplete =
    currentLanguage === 'pl' ? 'Brak lub błąd wyniku' : 'Missing or invalid results';
  const outcomes = visibleVerificationOutcomes();
  const concerns = outcomes.filter(({ status }) => status === 'issues_found').length;
  const uncertain = outcomes.filter(({ status }) => status === 'uncertain').length;
  const labels = currentLanguage === 'pl' ? ['Z problemami', 'Niepewne'] : ['With issues', 'Uncertain'];
  UI.verifyStatusMsg.textContent = [
    message,
    concerns && `${labels[0]}: ${concerns}`,
    uncertain && `${labels[1]}: ${uncertain}`,
    incompleteVerificationCount && `${incomplete}: ${incompleteVerificationCount}`,
  ].filter(Boolean).join(' · ');
}

function matchesVerificationFilters(question) {
  const language = UI.verifyLangFilter?.value || 'ALL';
  const category = UI.verifyCatFilter?.value || 'ALL';
  return (language === 'ALL' || (question.language || 'pl') === language) &&
    (category === 'ALL' || question.category === category);
}

function visibleVerificationOutcomes() {
  return verificationOutcomes.filter(({ questionObj, fingerprint }) =>
    matchesVerificationFilters(questionObj) && questionFingerprint(questionObj) === fingerprint
  );
}

function renderVerificationList() {
  if (isVerifying) return;
  const displayed = activeVerifications.filter(({ questionObj }) => matchesVerificationFilters(questionObj));

  UI.verifyList.innerHTML = '';

  if (displayed.length === 0) {
    const unverifiedOnly = UI.verifyUnverifiedOnly?.checked && !UI.verifyForceReverify?.checked;
    let remainingCount = 0;
    if (unverifiedOnly) {
      remainingCount = generatedQuestions.filter(
        (q) => matchesVerificationFilters(q) && !currentVerification(q)
      ).length;
    }

    if (unverifiedOnly && remainingCount > 0) {
      UI.verifyList.innerHTML = `
        <div class="flex flex-col items-center justify-center py-16 text-center">
          <span class="text-3xl mb-2">⏭️</span>
          <p class="text-gray-400 text-sm font-semibold mb-2">${translations.gen_verify_unverified_pool_status[currentLanguage].replace('{count}', remainingCount)}</p>
          <p class="text-gray-500 text-xs">${currentLanguage === 'pl' ? 'Kliknij przycisk poniżej, aby weryfikować pozostałe pytania.' : 'Use the button below to review remaining questions.'}</p>
        </div>
      `;
      UI.nextBatchVerifyBtn.textContent = translations.gen_verify_next_batch_btn[currentLanguage]
        .replace('{count}', remainingCount);
      UI.nextBatchVerifyBtn.classList.remove('hidden');
    } else {
      UI.verifyList.innerHTML = `
        <div class="flex flex-col items-center justify-center py-16 text-center">
          <p class="text-gray-400 text-sm font-semibold">${
            unverifiedOnly
              ? currentLanguage === 'pl'
                ? 'Brak pytań bez aktualnego wyniku kontroli.'
                : 'Every question has a current review outcome.'
              : translations.gen_verify_none[currentLanguage]
          }</p>
        </div>
      `;
      UI.nextBatchVerifyBtn.classList.add('hidden');
    }

    UI.verifyList.classList.remove('hidden');
    UI.saveAllVerifyBtn.classList.add('hidden');
    verificationStatus(0);
    renderVerificationFindings(displayed);
    return;
  }

  UI.nextBatchVerifyBtn.classList.add('hidden');
  UI.saveAllVerifyBtn.classList.remove('hidden');
  UI.verifyList.classList.remove('hidden');
  verificationStatus(displayed.length);

  displayed.forEach((item) => {
    const index = activeVerifications.indexOf(item);
    const card = document.createElement('div');
    card.className =
      'bg-slate-950 bg-opacity-40 border border-slate-800 rounded-xl p-5 space-y-4 text-xs';

    // Confidence badge styling
    let badgeColor = 'bg-gray-800 text-gray-400';
    let badgeText = translations.gen_verify_confidence_medium[currentLanguage];
    const conf = (item.confidence || 'medium').toLowerCase();
    if (conf === 'high') {
      badgeColor =
        'bg-emerald-950 bg-opacity-40 text-emerald-400 border border-emerald-800 border-opacity-40';
      badgeText = translations.gen_verify_confidence_high[currentLanguage];
    } else if (conf === 'medium') {
      badgeColor =
        'bg-amber-950 bg-opacity-40 text-amber-400 border border-amber-800 border-opacity-40';
      badgeText = translations.gen_verify_confidence_medium[currentLanguage];
    } else if (conf === 'low') {
      badgeColor =
        'bg-rose-950 bg-opacity-40 text-rose-400 border border-rose-850 border-opacity-40';
      badgeText = translations.gen_verify_confidence_low[currentLanguage];
    }

    // Verification metadata HTML badge
    let verificationMetaHtml = '';
    if (currentVerification(item.questionObj)) {
      const dateStr = new Date(item.questionObj.verification.date).toLocaleString(
        currentLanguage === 'pl' ? 'pl-PL' : 'en-US'
      );
      verificationMetaHtml = `
        <span class="flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] bg-slate-800 text-gray-300 border border-slate-700">
          <span>🛡️</span> <strong>${translations.gen_verify_last_verified[currentLanguage]}:</strong> ${dateStr} (${escapeHtml(item.questionObj.verification.model || 'AI')})
        </span>
      `;
    } else {
      verificationMetaHtml = `
        <span class="flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] bg-slate-800 text-gray-500 border border-slate-700 border-dashed">
          <span>🛡️</span> <em>${translations.gen_verify_not_verified[currentLanguage]}</em>
        </span>
      `;
    }

    card.innerHTML = `
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-800">
        <div class="flex items-center gap-2 flex-wrap text-white">
          <span class="bg-indigo-950 bg-opacity-50 text-indigo-300 font-semibold px-2 py-0.5 rounded uppercase tracking-wider text-[10px]">${escapeHtml(item.questionObj.category)}</span>
          ${
            item.questionObj.subcategory
              ? `<span class="bg-slate-800 text-gray-400 px-2 py-0.5 rounded text-[10px]">${escapeHtml(item.questionObj.subcategory)}</span>`
              : ''
          }
          <span class="bg-slate-800 text-indigo-400 font-bold px-2 py-0.5 rounded text-[10px] uppercase">${escapeHtml(
            item.questionObj.language || 'pl'
          )}</span>
          <span class="flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] ${badgeColor}">
            <span>🎯</span> <strong>${translations.gen_verify_confidence[currentLanguage]}:</strong> ${badgeText}
          </span>
          ${verificationMetaHtml}
        </div>
        <div class="flex gap-2">
          <button class="accept-verify-btn bg-emerald-700 hover:bg-emerald-600 text-white px-3 py-1.5 rounded font-semibold transition-colors flex items-center gap-1" data-index="${index}">
            ✔️ ${translations.gen_verify_accept_btn[currentLanguage]}
          </button>
          <button class="reject-verify-btn bg-slate-800 hover:bg-slate-700 text-gray-400 hover:text-white px-3 py-1.5 rounded transition-colors" data-index="${index}">
            🗑️ ${translations.gen_verify_reject_btn[currentLanguage]}
          </button>
        </div>
      </div>

      <div class="bg-amber-950 bg-opacity-20 border border-amber-800 border-opacity-40 text-amber-300 p-3 rounded-lg flex flex-col gap-1">
        <span class="font-bold text-[10px] uppercase tracking-wider text-amber-400">⚠️ ${
          translations.gen_verify_th_issues[currentLanguage]
        }:</span>
        <ul class="list-disc list-inside space-y-0.5 pl-1">
          ${item.issues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join('')}
        </ul>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <!-- Original -->
        <div class="space-y-3 bg-slate-900 bg-opacity-30 p-4 rounded-lg border border-slate-850">
          <span class="block font-bold text-gray-500 uppercase tracking-wider text-[10px]">${
            translations.gen_verify_th_original[currentLanguage]
          }</span>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_q_text[currentLanguage]
            }:</label>
            <div class="text-gray-300 bg-slate-950 bg-opacity-45 px-2.5 py-1.5 rounded border border-slate-900 border-opacity-60 break-words whitespace-pre-line">${escapeHtml(
              item.questionObj.question
            )}</div>
          </div>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_options_title[currentLanguage]
            }:</label>
            <div class="grid grid-cols-2 gap-2">
              ${item.questionObj.options
                .map((opt) => {
                  const isCorrect = opt === item.questionObj.answer;
                  return `<div class="px-2.5 py-1.5 rounded border ${
                    isCorrect
                      ? 'bg-emerald-950 bg-opacity-20 border-emerald-800 border-opacity-40 text-emerald-400 font-semibold'
                      : 'bg-slate-950 bg-opacity-45 border-slate-900 border-opacity-60 text-gray-400'
                  } break-words">${escapeHtml(opt)}</div>`;
                })
                .join('')}
            </div>
          </div>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_explanation_correct[currentLanguage]
            }:</label>
            <div class="text-gray-300 bg-slate-950 bg-opacity-45 px-2.5 py-1.5 rounded border border-slate-900 border-opacity-60 break-words whitespace-pre-line">${escapeHtml(
              item.questionObj.explanation_correct
            )}</div>
          </div>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_explanation_incorrect[currentLanguage]
            }:</label>
            <div class="text-gray-300 bg-slate-950 bg-opacity-45 px-2.5 py-1.5 rounded border border-slate-900 border-opacity-60 break-words whitespace-pre-line">${escapeHtml(
              item.questionObj.explanation_incorrect
            )}</div>
          </div>
        </div>

        <!-- Suggested -->
        <div class="space-y-3 bg-indigo-950 bg-opacity-10 p-4 rounded-lg border border-indigo-950 border-opacity-40">
          <span class="block font-bold text-indigo-400 uppercase tracking-wider text-[10px]">${
            translations.gen_verify_th_suggested[currentLanguage]
          }</span>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_q_text[currentLanguage]
            }:</label>
            <textarea class="verify-q-textarea w-full px-2.5 py-1.5 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none" rows="2" data-index="${index}">${escapeHtml(
              item.newQuestionText
            )}</textarea>
          </div>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_options_title[currentLanguage]
            }:</label>
            <div class="grid grid-cols-2 gap-2">
              ${item.newOptions
                .map(
                  (opt, optIdx) => `
                <input type="text" class="verify-opt-input w-full px-2.5 py-1.5 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none" data-index="${index}" data-opt-idx="${optIdx}" value="${escapeHtml(opt)}">
              `
                )
                .join('')}
            </div>
          </div>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_correct_hint[currentLanguage]
            }:</label>
            <select class="verify-ans-select w-full px-2.5 py-1.5 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none" data-index="${index}">
              ${item.newOptions
                .map(
                  (opt) => `
                <option value="${escapeHtml(opt)}" ${opt === item.newAnswerText ? 'selected' : ''}>${escapeHtml(opt)}</option>
              `
                )
                .join('')}
            </select>
          </div>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_explanation_correct[currentLanguage]
            }:</label>
            <textarea class="verify-exp-c-textarea w-full px-2.5 py-1.5 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none" rows="2" data-index="${index}">${escapeHtml(
              item.explanationCorrect
            )}</textarea>
          </div>
          <div>
            <label class="block text-[9px] text-gray-500 font-semibold mb-0.5">${
              translations.gen_modal_explanation_incorrect[currentLanguage]
            }:</label>
            <textarea class="verify-exp-i-textarea w-full px-2.5 py-1.5 bg-slate-850 border border-slate-700 rounded text-white focus:border-indigo-500 outline-none" rows="2" data-index="${index}">${escapeHtml(
              item.explanationIncorrect
            )}</textarea>
          </div>
        </div>
      </div>
    `;

    // Connect reactive inputs
    const qTextarea = card.querySelector('.verify-q-textarea');
    qTextarea.addEventListener('input', (e) => {
      item.newQuestionText = e.target.value;
    });

    const expCTextarea = card.querySelector('.verify-exp-c-textarea');
    expCTextarea.addEventListener('input', (e) => {
      item.explanationCorrect = e.target.value;
    });

    const expITextarea = card.querySelector('.verify-exp-i-textarea');
    expITextarea.addEventListener('input', (e) => {
      item.explanationIncorrect = e.target.value;
    });

    const optInputs = card.querySelectorAll('.verify-opt-input');
    const ansSelect = card.querySelector('.verify-ans-select');

    optInputs.forEach((input) => {
      input.addEventListener('input', (e) => {
        const optIdx = parseInt(e.target.dataset.optIdx);
        const oldVal = item.newOptions[optIdx];
        const newVal = e.target.value.trim();
        item.newOptions[optIdx] = newVal;

        // Sync options with selector dropdown
        const selectOptions = ansSelect.querySelectorAll('option');
        if (selectOptions[optIdx]) {
          selectOptions[optIdx].value = newVal;
          selectOptions[optIdx].textContent = newVal;
        }

        // If the correct answer matches the old value, update it
        if (item.newAnswerText === oldVal) {
          item.newAnswerText = newVal;
        }
      });
    });

    ansSelect.addEventListener('change', (e) => {
      item.newAnswerText = e.target.value;
    });

    // Accept/Reject buttons
    card.querySelector('.accept-verify-btn').addEventListener('click', async () => {
      const question = applyVerificationSuggestion(item);
      if (!question) return;
      activeVerifications.splice(index, 1);
      showNotification(translations.gen_verify_saved_single[currentLanguage]);
      renderVerificationList();
      updateTable();
      if (openedDirHandle) {
        await saveCategoryToDirectory(question.category, openedDirHandle, question.language);
      }
    });

    card.querySelector('.reject-verify-btn').addEventListener('click', () => {
      activeVerifications.splice(index, 1);
      showNotification(
        currentLanguage === 'pl'
          ? 'Odrzucono sugestię poprawki.'
          : 'Rejected correction suggestion.'
      );
      renderVerificationList();
    });

    UI.verifyList.appendChild(card);
  });
  renderVerificationFindings(displayed);
}

function renderVerificationFindings(displayed) {
  const suggested = new Set(displayed.map(({ questionObj }) => questionObj.id));
  for (const { questionObj, status, issues } of visibleVerificationOutcomes()) {
    if (status === 'passed' || suggested.has(questionObj.id)) continue;
    const entry = document.createElement('p');
    entry.className = 'text-gray-300 p-3 border border-slate-800 rounded';
    const label = status === 'uncertain'
      ? (currentLanguage === 'pl' ? 'Niepewne' : 'Uncertain')
      : (currentLanguage === 'pl' ? 'Wykryto problemy' : 'Issues found');
    const details = Array.isArray(issues) ? issues.filter((issue) => typeof issue === 'string') : [];
    entry.textContent = [label, questionObj.question, ...details].join(' · ');
    UI.verifyList.appendChild(entry);
  }
}

function applyVerificationSuggestion(item) {
  const q = generatedQuestions.find((question) => question.id === item.questionObj.id);
  if (!q || questionFingerprint(q) !== item.fingerprint) {
    showNotification(
      currentLanguage === 'pl'
        ? 'Pytanie zmieniło się od czasu kontroli.'
        : 'The question changed since review.',
      true
    );
    return null;
  }
  if (
    typeof item.newQuestionText !== 'string' ||
    !item.newQuestionText.trim() ||
    item.newOptions.length !== 4 ||
    item.newOptions.some((o) => typeof o !== 'string' || !o.trim()) ||
    new Set(item.newOptions.map((o) => o.trim().toLowerCase())).size !== 4 ||
    !item.newOptions.includes(item.newAnswerText)
  ) {
    showNotification(
      currentLanguage === 'pl'
        ? 'Sugestia ma niepoprawną strukturę.'
        : 'The suggestion has an invalid structure.',
      true
    );
    return null;
  }
  Object.assign(q, {
    question: item.newQuestionText,
    answer: item.newAnswerText,
    options: [...item.newOptions],
    explanation_correct: item.explanationCorrect,
    explanation_incorrect: item.explanationIncorrect,
  });
  return q;
}

async function saveAllVerifications() {
  if (isVerifying || !activeVerifications.length) return;
  const affected = new Map();
  let count = 0;
  activeVerifications = activeVerifications.filter((item) => {
    if (!matchesVerificationFilters(item.questionObj)) return true;
    const question = applyVerificationSuggestion(item);
    if (!question) return true;
    affected.set(JSON.stringify([question.category, question.language]), question);
    count++;
    return false;
  });
  showNotification(translations.gen_verify_saved_all[currentLanguage].replace('{count}', count));
  updateTable();
  if (openedDirHandle) {
    for (const q of affected.values()) {
      await saveCategoryToDirectory(q.category, openedDirHandle, q.language);
    }
  }
  renderVerificationList();
}

window.addEventListener('DOMContentLoaded', initialize);
