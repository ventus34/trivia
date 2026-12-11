/**
 * @file client-adapter.js
 * Client-side API adapter that replaces the FastAPI backend.
 * Dedicated to Offline Database play (JSON files).
 */

import { initializeApp } from './main.js';
import { gameState, setState } from './state.js';
import { translations } from './config.js';
import { notify } from './error-bus.js';
import { loadCategoryCatalog, resolveCategoryIds, sameCategoryIds } from './category-selection.js';

let databaseRequest = 0;

function readJsonSetting(key, fallback, validate) {
  try {
    const storedValue = localStorage.getItem(key);
    if (storedValue === null) return fallback;

    const value = JSON.parse(storedValue);
    return validate(value) ? value : fallback;
  } catch (error) {
    console.warn(`Ignoring invalid saved setting "${key}".`, error);
    return fallback;
  }
}

function readStringSetting(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch (error) {
    console.warn(`Could not read saved setting "${key}".`, error);
    return fallback;
  }
}

function saveSetting(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`Could not save setting "${key}".`, error);
  }
}

const clientAdapter = {
  isConfigured() {
    return gameState.loadedDatabase !== null;
  },

  loadSettings() {
    const savedDbUrl = readStringSetting('trivia_db_url', 'categories');

    setState(
      {
        playMode: 'database',
        databaseUrl: savedDbUrl,
        selectedCategoryIds: readJsonSetting(
          'trivia_selected_category_ids',
          [],
          (value) => Array.isArray(value) && value.every((id) => typeof id === 'string')
        ),
        askedQuestions: readJsonSetting(
          'trivia_asked_questions',
          [],
          (value) => Array.isArray(value) && value.every((question) => typeof question === 'string')
        ),
      },
      'state:load-playmode'
    );

    return this.loadDatabase('categories');
  },

  saveSettings() {
    if (gameState.playMode) {
      saveSetting('trivia_play_mode', gameState.playMode);
    }
    if (gameState.databaseUrl) {
      saveSetting('trivia_db_url', gameState.databaseUrl);
    }
    if (Array.isArray(gameState.selectedCategoryIds)) {
      saveSetting('trivia_selected_category_ids', JSON.stringify(gameState.selectedCategoryIds));
    }
    if (gameState.askedQuestions) {
      saveSetting('trivia_asked_questions', JSON.stringify(gameState.askedQuestions));
    }
  },

  async loadDatabase(dbUrl) {
    if (dbUrl === 'custom' || gameState.gameId) return;

    const request = ++databaseRequest;
    let selectedIds = Array.isArray(gameState.selectedCategoryIds)
      ? [...gameState.selectedCategoryIds]
      : [];
    const needsLoad = selectedIds.length === 6;
    setState({ loadedCategoryIds: [], isLoadingCategories: needsLoad }, 'state:category-selection');
    if (!needsLoad) return;

    const isCurrent = () =>
      request === databaseRequest &&
      !gameState.gameId &&
      sameCategoryIds(selectedIds, gameState.selectedCategoryIds);

    try {
      if (!gameState.allCategories || gameState.allCategories.length === 0) {
        const catalog = await loadCategoryCatalog();
        if (!isCurrent()) return;
        gameState.allCategories = [...catalog];
      }

      selectedIds = resolveCategoryIds(selectedIds, gameState.allCategories);
      if (!sameCategoryIds(selectedIds, gameState.selectedCategoryIds)) {
        gameState.selectedCategoryIds = [...selectedIds];
      }
      if (selectedIds.length !== 6) return;

      const fetchPromises = selectedIds.map(async (id) => {
        const cat = gameState.allCategories?.find((c) => c.id === id);
        if (cat.is_custom) {
          return cat;
        }

        const catRes = await fetch(cat.path);
        if (!catRes.ok) throw new Error(`HTTP ${catRes.status} for ${cat.path}`);
        return await catRes.json();
      });

      const loadedCats = await Promise.all(fetchPromises);
      if (!isCurrent()) return;

      const mergedQuestions = [];
      const categoryNames = [];

      loadedCats.forEach((cat) => {
        categoryNames.push(cat.name);
        const questions = (cat.questions || []).map((q) => ({
          ...q,
          category: cat.name,
        }));
        mergedQuestions.push(...questions);
      });

      const data = {
        name: gameState.currentLanguage === 'pl' ? 'Wybrane kategorie' : 'Selected categories',
        language: gameState.currentLanguage || 'pl',
        categories: categoryNames,
        questions: mergedQuestions,
      };

      setState(
        {
          loadedDatabase: data,
          loadedCategoryIds: selectedIds,
          isLoadingCategories: false,
          categories: categoryNames,
        },
        'state:database-loaded'
      );

      const event = new CustomEvent('database-loaded', { detail: data });
      window.dispatchEvent(event);
    } catch (err) {
      if (!isCurrent()) return;
      console.error('client-adapter.js: Failed to load category JSONs', err);
      notify(
        {
          title: gameState.currentLanguage === 'pl' ? 'Błąd bazy danych' : 'Database Error',
          body:
            gameState.currentLanguage === 'pl'
              ? 'Nie udało się wczytać pytań dla wybranych kategorii.'
              : 'Failed to load questions for selected categories.',
        },
        'error'
      );
    } finally {
      if (request === databaseRequest && gameState.isLoadingCategories) {
        setState({ isLoadingCategories: false }, 'state:category-selection');
      }
    }
  },

  setCustomDatabase(data) {
    databaseRequest++;
    setState(
      {
        loadedDatabase: data,
        loadedCategoryIds: [...(gameState.selectedCategoryIds || [])],
        isLoadingCategories: false,
        categories: data.categories || [],
      },
      'state:database-loaded'
    );
    console.log(`client-adapter.js: Custom database set: ${data.name}`);
    const event = new CustomEvent('database-loaded', { detail: data });
    window.dispatchEvent(event);
  },

  async preloadQuestions() {
    // No-op
  },

  async generateCategories(_theme) {
    if (gameState.loadedDatabase) {
      return gameState.loadedDatabase.categories.slice(0, 6);
    }
    return translations.default_categories[gameState.currentLanguage].split(', ');
  },

  async generateQuestion(category) {
    if (!gameState.loadedDatabase) throw new Error('No database loaded.');
    const allQs = gameState.loadedDatabase.questions.filter(
      (q) => q.category.toLowerCase().trim() === category.toLowerCase().trim()
    );
    if (allQs.length === 0) {
      throw new Error(
        gameState.currentLanguage === 'pl'
          ? `Brak pytań dla kategorii "${category}" w tej bazie danych.`
          : `No questions for category "${category}" in this database.`
      );
    }

    let asked = gameState.askedQuestions || [];
    let available = allQs.filter((q) => !asked.includes(q.question));

    if (available.length === 0) {
      console.log(
        `client-adapter: All questions in "${category}" have been asked. Resetting history for this category.`
      );
      const categoryQuestions = new Set(allQs.map((q) => q.question));
      asked = asked.filter((qText) => !categoryQuestions.has(qText));
      available = allQs;
    }

    const q = available[Math.floor(Math.random() * available.length)];

    const updatedAsked = [...asked, q.question];
    setState({ askedQuestions: updatedAsked }, 'state:add-asked');
    saveSetting('trivia_asked_questions', JSON.stringify(updatedAsked));

    return {
      question: q.question,
      options: q.options ? q.options.slice(0, 4) : [],
      answer: q.answer,
      subcategory: q.subcategory || '',
      explanation_correct: q.explanation_correct || '',
      explanation_incorrect: q.explanation_incorrect || '',
    };
  },

  async getIncorrectAnswerExplanation() {
    return {
      explanation:
        (gameState.currentQuestionData && gameState.currentQuestionData.explanation_incorrect) ||
        (gameState.currentLanguage === 'pl'
          ? 'Odpowiedź jest niepoprawna.'
          : 'The answer is incorrect.'),
    };
  },

  async getCategoryMutationChoices(_oldCategory, _existingCategories = []) {
    return [];
  },
};

setState({ api: clientAdapter });
window.clientAdapter = clientAdapter;

export { clientAdapter };
initializeApp(clientAdapter);
