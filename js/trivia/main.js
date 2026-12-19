/**
 * @file main.js
 * This is the main entry point for the trivia board game application.
 * It initializes the game and sets up all event listeners.
 */

import { UI } from './dom.js';
import { translations } from './config.js';
import { gameState } from './state.js';
import { notify } from './error-bus.js';
import { setLanguage, registerUIHandlers, goToWizardStep } from './ui.js';
import { loadGameState, restoreGameState } from './services/persistence-service.js';
import {
  askQuestion, handleSquareClick, checkWinCondition, nextTurn, previewAnswerOutcome, commitAnswerVerdict,
  resumePendingTurn,
} from './game-flow.js';
import { handleSuggestAlternatives } from './game-api.js';
import { setupEventListeners } from './ui-events.js';
import { setupStateSubscriptions } from './ui-state.js';
import { setApiAdapter, getApiAdapter } from './services/api-service.js';
import { setupInputControls } from './input-controls.js';
import { initReadingCards } from './reading-cards.js';
import { readStoredPreference } from './utils.js';

/**
 * Global fetch wrapper for handling network errors gracefully.
 * @param {string} url - The URL to fetch.
 * @param {object} options - The fetch options.
 * @returns {Promise<Response>} The fetch response.
 */
export async function fetchWithErrorHandling(url, options) {
  try {
    const response = await fetch(url, options);
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response;
  } catch (error) {
    console.error('Network error:', error);
    // Show a user-friendly error message
    notify(
      {
        title: translations.network_error_title[gameState.currentLanguage],
        body: translations.network_error_body[gameState.currentLanguage],
      },
      'error',
      5000
    );
    throw error;
  }
}

/**
 * Initializes the entire application, sets up event listeners, and injects the API adapter.
 * @param {object} apiAdapter - An object with methods for communicating with the backend.
 */
export async function initializeApp(apiAdapter) {
  setApiAdapter(apiAdapter);
  initReadingCards({ language: () => gameState.currentLanguage });

  registerUIHandlers({
    handleSquareClick,
    askQuestion,
    nextTurn,
    checkWinCondition,
    previewAnswerOutcome,
    commitAnswerVerdict,
    resumePendingTurn,
    handleSuggestAlternatives,
  });

  const urlParams = new URLSearchParams(window.location.search);
  const shouldLoadGame = urlParams.get('loadGame') === 'true';
  const savedGame = loadGameState();
  console.log('main.js: loadGameState returned:', savedGame);

  if (savedGame) {
    console.log(
      "main.js: saved game found, removing 'hidden' class from loadGameBtn:",
      UI.loadGameBtn
    );
    UI.loadGameBtn.classList.remove('hidden');
    if (UI.loadGameSummary && Array.isArray(savedGame.players)) {
      const total = Array.isArray(savedGame.categories) ? savedGame.categories.length : 6;
      UI.loadGameSummary.textContent = savedGame.players
        .map((p) => `${p.emoji || '🎲'} ${p.name} ${new Set(p.wedges || []).size}/${total}`)
        .join(' · ');
    }
    UI.loadGameBtn.addEventListener('click', () => {
      console.log('main.js: load last game button clicked');
      const latestSave = loadGameState();
      if (latestSave) {
        restoreGameState(latestSave);
      } else {
        console.warn('main.js: click triggered but no save game found in localStorage');
      }
    });
  } else {
    console.log('main.js: no saved game found, load last game button will remain hidden');
  }

  setupStateSubscriptions();

  const api = getApiAdapter();
  if (api && api.loadSettings) {
    api.loadSettings();
  }

  if (shouldLoadGame && savedGame) {
    restoreGameState(savedGame);
  } else {
    setLanguage(readStoredPreference('trivia_lang') || 'pl');
    goToWizardStep(1);
  }

  setupEventListeners();
  setupInputControls();
}
