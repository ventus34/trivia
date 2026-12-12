import { describe, it, expect, vi, beforeEach } from 'vitest';

// Define document and localStorage mocks before importing files that use them
global.document = {
    getElementById: vi.fn().mockReturnValue({
        classList: {
            add: vi.fn(),
            remove: vi.fn(),
            toggle: vi.fn()
        },
        value: 'mock-value',
        addEventListener: vi.fn(),
        querySelector: vi.fn(),
        parentNode: {
            replaceChild: vi.fn()
        },
        cloneNode: vi.fn().mockImplementation(() => ({
            addEventListener: vi.fn(),
            classList: { remove: vi.fn() },
            parentNode: { replaceChild: vi.fn() }
        }))
    }),
    querySelector: vi.fn().mockReturnValue({
        remove: vi.fn()
    }),
    querySelectorAll: vi.fn().mockReturnValue([]),
    documentElement: { lang: 'pl' }
};

global.localStorage = {
    getItem: vi.fn().mockReturnValue(null),
    setItem: vi.fn(),
    removeItem: vi.fn()
};

global.window = {
    location: {
        reload: vi.fn(),
        search: ''
    }
};

describe('Persistence Service', () => {
    let saveGameState, loadGameState, downloadGameState, gameState, setState, createBoardLayout;
    const categories = ['Kat1', 'Kat2', 'Kat3', 'Kat4', 'Kat5', 'Kat6'];
    const loadedDatabase = { categories, questions: categories.map((category) => ({
        category, question: '2 + 2?', answer: '4', options: [3, 4, 5, 6]
    })) };

    beforeEach(async () => {
        vi.clearAllMocks();
        
        // Import dynamically to ensure globals are defined first
        const persistence = await import('../js/trivia/services/persistence-service.js');
        saveGameState = persistence.saveGameState;
        loadGameState = persistence.loadGameState;
        downloadGameState = persistence.downloadGameState;
        
        const state = await import('../js/trivia/state.js');
        gameState = state.gameState;
        setState = state.setState;
        
        const board = await import('../js/trivia/board.js');
        createBoardLayout = board.createBoardLayout;

        // Reset gameState
        setState({
            gameId: 'game-123',
            players: [
                { name: 'Player 1', emoji: '🎲', position: 0, color: '#ff0000', wedges: [] }
            ],
            categories,
            loadedDatabase,
            board: [],
            theme: 'test-theme',
            includeCategoryTheme: false,
            mutateCategories: false,
            currentPlayerIndex: 0,
            isAwaitingMove: false,
            lastAnswerWasCorrect: false,
            categoryTopicHistory: {},
            possiblePaths: {},
            selectedQuestionModel: 'trivia',
            selectedQuestionProvider: 'custom',
            selectedExplanationModel: 'trivia',
            selectedExplanationProvider: 'custom',
            selectedBlueprintModel: 'trivia',
            selectedBlueprintProvider: 'custom',
            selectedCategoryModel: 'trivia',
            currentProvider: 'custom',
            api: {
                isConfigured: () => true
            }
        });
        createBoardLayout();
    });

    it('should save game state without throwing', () => {
        let savedData = null;
        global.localStorage.setItem = vi.fn((key, val) => {
            if (key === 'savedQuizGame') {
                savedData = JSON.parse(val);
            }
        });

        expect(() => saveGameState()).not.toThrow();
        expect(savedData).not.toBeNull();
        expect(savedData.gameId).toBe('game-123');
        expect(savedData.players.length).toBe(1);
        expect(savedData.api).toBeUndefined(); // Excluded key
        expect(savedData.board).toBeUndefined(); // Excluded key
    });

    it('exports the same JSON through the native dialog and autosave', async () => {
        const invoke = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('__TAURI__', { core: { invoke } });

        try {
            saveGameState();
            await downloadGameState();
            const [, savedJSON] = global.localStorage.setItem.mock.lastCall;
            const [command, { contents }] = invoke.mock.lastCall;

            expect(command).toBe('export_game_save');
            expect(JSON.parse(contents)).toEqual(JSON.parse(savedJSON));
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('should load game state', () => {
        const mockSaved = {
            gameId: 'game-456',
            players: [{ name: 'Player 2', position: 5 }],
            categories,
            loadedDatabase,
        };
        global.localStorage.getItem = vi.fn((key) => {
            if (key === 'savedQuizGame') {
                return JSON.stringify(mockSaved);
            }
            return null;
        });

        const loaded = loadGameState();
        expect(loaded).not.toBeNull();
        expect(loaded.gameId).toBe('game-456');
    });

    it('rejects imported saves with a missing or mismatched database before changing the game', async () => {
        const { restoreGameState } = await import('../js/trivia/services/persistence-service.js');
        const { UI } = await import('../js/trivia/dom.js');
        UI.notificationContainer = { appendChild: vi.fn() };
        const createElement = document.createElement;
        vi.useFakeTimers();
        document.createElement = () => ({
            append: vi.fn(), appendChild: vi.fn(), classList: { add: vi.fn(), remove: vi.fn() },
        });
        const save = { gameId: 'other-game', players: [{ position: 0 }], categories };
        try {
            expect(restoreGameState(save)).toBe(false);
            expect(restoreGameState({
                ...save,
                loadedDatabase: { questions: loadedDatabase.questions.slice(1) },
            })).toBe(false);
            expect(gameState.gameId).toBe('game-123');
            expect(gameState.loadedDatabase).toBe(loadedDatabase);
        } finally {
            document.createElement = createElement;
            vi.clearAllTimers();
            vi.useRealTimers();
        }
    });

    it('ignores saved games that cannot fit the six-category board', () => {
        global.localStorage.getItem = vi.fn((key) => {
            if (key === 'savedQuizGame') {
                return JSON.stringify({
                    gameId: 'broken-game',
                    players: [{ name: 'Player 1', position: 5 }],
                    categories: ['Only one category']
                });
            }
            return null;
        });

        expect(loadGameState()).toBeNull();
    });
});
