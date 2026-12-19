/**
 * @file ui-board.js
 * Board rendering and board-related UI updates.
 */

import { CONFIG, translations } from './config.js';
import { gameState } from './state.js';
import { UI } from './dom.js';
import { uiHandlers } from './ui-handlers.js';

let diceOrientation = { x: 0, y: 0 };
let scorePage = 0;
let lastTurnIndex = null;
let pinnedLegendCategory = null;

function clearMovePreview() {
  document.querySelectorAll('#board .move-preview, #board .path-step').forEach((el) => {
    el.classList.remove('move-preview', 'path-step');
  });
  document.querySelectorAll('.move-option.move-preview').forEach((el) => {
    el.classList.remove('move-preview');
  });
  document.querySelectorAll('.board-connections line.path-edge').forEach((line) => {
    line.classList.remove('path-edge');
  });
}

function previewMovePath(destinationId) {
  clearMovePreview();
  if (destinationId === null || destinationId === undefined) return;
  const path = gameState.possiblePaths?.[destinationId];
  const destSquare = document.getElementById(`square-${destinationId}`);
  const destOption = UI.moveOptions?.querySelector?.(`[data-destination="${destinationId}"]`);
  destSquare?.classList.add('move-preview');
  destOption?.classList.add('move-preview');
  if (!Array.isArray(path) || path.length < 2) return;

  path.forEach((nodeId) => {
    document.getElementById(`square-${nodeId}`)?.classList.add('path-step');
  });
  for (let i = 0; i < path.length - 1; i++) {
    const a = String(path[i]);
    const b = String(path[i + 1]);
    const edge =
      document.querySelector(`.board-connections line[data-from="${a}"][data-to="${b}"]`) ||
      document.querySelector(`.board-connections line[data-from="${b}"][data-to="${a}"]`);
    edge?.classList.add('path-edge');
  }
}

function applyLegendHighlight(categoryIndex) {
  const board = UI.boardElement;
  if (!board) return;
  board.querySelectorAll?.('.board-square.legend-highlight').forEach((el) => {
    el.classList.remove('legend-highlight');
  });
  UI.categoryLegend?.querySelectorAll?.('.category-legend-item').forEach((item) => {
    item.classList.toggle('is-active', item.id === `legend-cat-${categoryIndex}`);
  });
  if (categoryIndex === null || categoryIndex === undefined) {
    board.classList.remove('has-legend-highlight');
    return;
  }
  board.classList.add('has-legend-highlight');
  board.querySelectorAll?.(`.board-square[data-category-index="${categoryIndex}"]`).forEach((el) => {
    el.classList.add('legend-highlight');
  });
}

function updateBoardHqStates(currentPlayer) {
  if (!currentPlayer || !gameState.board) return;
  gameState.board.forEach((square) => {
    if (square.type !== CONFIG.SQUARE_TYPES.HQ) return;
    const cell = document.getElementById(`square-${square.id}`);
    if (!cell?.classList) return;
    const earned = currentPlayer.wedges.includes(square.categoryIndex);
    cell.classList.remove('hq-earned', 'hq-needed');
    cell.classList.add(earned ? 'hq-earned' : 'hq-needed');
  });
}

function renderScorePagination() {
  const nav = document.getElementById('score-pagination');
  if (!nav) return;
  const total = Math.ceil(gameState.players.length / 4);
  nav.innerHTML = '';
  nav.hidden = total <= 1;
  if (total <= 1) return;
  const en = gameState.currentLanguage === 'en';
  nav.setAttribute('aria-label', en ? 'Player pages' : 'Strony graczy');
  const previous = document.createElement('button');
  const next = document.createElement('button');
  const status = document.createElement('span');
  previous.type = next.type = 'button';
  previous.textContent = '‹';
  next.textContent = '›';
  previous.setAttribute('aria-label', en ? 'Previous players' : 'Poprzedni gracze');
  next.setAttribute('aria-label', en ? 'Next players' : 'Następni gracze');
  previous.disabled = scorePage === 0;
  next.disabled = scorePage >= total - 1;
  status.textContent = `${scorePage + 1} / ${total}`;
  status.setAttribute('aria-live', 'polite');
  const changePage = (delta) => {
    scorePage += delta;
    renderScores();
    const direction = delta < 0 ? 'first' : 'last';
    const opposite = delta < 0 ? 'last' : 'first';
    (document.querySelector(`#score-pagination button:${direction}-child:not(:disabled)`) ||
      document.querySelector(`#score-pagination button:${opposite}-child:not(:disabled)`))?.focus();
  };
  previous.addEventListener('click', () => changePage(-1));
  next.addEventListener('click', () => changePage(1));
  nav.append(previous, status, next);
}


function moveDescription(square, player) {
  const lang = gameState.currentLanguage;
  const { HQ, HUB, ROLL_AGAIN } = CONFIG.SQUARE_TYPES;
  if (square.type === HUB) return [translations.choose_category_title[lang], null, 'hub'];
  if (square.type === ROLL_AGAIN) return [translations.roll_again[lang], null, 'reroll'];
  const category = gameState.categories[square.categoryIndex];
  if (square.type !== HQ) return [category, null, null];
  const needsWedge = !player.wedges.includes(square.categoryIndex);
  const detail = needsWedge ? 'play_for_wedge' : 'headquarters';
  return [category, translations[detail][lang], needsWedge ? 'wedge' : null];
}

export function renderAvailableMoves(destinationIds = []) {
  clearMovePreview();
  document.querySelectorAll('#board .highlighted-move').forEach((cell) => {
    cell.classList.remove('highlighted-move', 'move-preview');
    cell.disabled = true;
    cell.setAttribute('aria-hidden', 'true');
  });
  UI.moveOptions.textContent = '';
  UI.moveOptions.hidden = !destinationIds.length;
  if (UI.rollDiceHint) {
    const lang = gameState.currentLanguage || 'pl';
    UI.rollDiceHint.textContent = destinationIds.length
      ? translations.dice_hint_move[lang]
      : translations.dice_hint_ready[lang];
  }
  if (!destinationIds.length) return;

  const player = gameState.players[gameState.currentPlayerIndex];
  destinationIds.forEach((id, index) => {
    const square = gameState.board.find((entry) => entry.id === Number(id));
    const cell = document.getElementById(`square-${id}`);
    const number = String(index + 1);
    const [name, detail, tagKind] = moveDescription(square, player);

    cell.classList.add('highlighted-move');
    cell.disabled = false;
    cell.removeAttribute('aria-hidden');
    cell.setAttribute('aria-label', [number, name, detail].filter(Boolean).join('. '));
    cell.querySelector('.move-number').textContent = number;
    cell.onmouseenter = () => previewMovePath(square.id);
    cell.onmouseleave = () => clearMovePreview();
    cell.onfocus = () => previewMovePath(square.id);
    cell.onblur = () => clearMovePreview();

    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'move-option';
    option.dataset.destination = id;
    option.setAttribute('data-controller-focus', '');
    const color = CONFIG.CATEGORY_COLORS[square.categoryIndex];
    if (color) option.style.setProperty('--move-color', color);
    const badge = document.createElement('span');
    badge.className = 'move-number';
    badge.textContent = number;

    const label = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = name;
    label.appendChild(title);
    if (detail) {
      const description = document.createElement('small');
      description.textContent = tagKind === 'wedge' ? `★ ${detail}` : detail;
      if (tagKind) description.className = `move-tag--${tagKind}`;
      label.appendChild(description);
    }
    option.append(badge, label);
    option.addEventListener('focus', () => previewMovePath(square.id));
    option.addEventListener('blur', () => clearMovePreview());
    option.addEventListener('mouseenter', () => previewMovePath(square.id));
    option.addEventListener('mouseleave', () => clearMovePreview());
    option.addEventListener('click', () => uiHandlers.handleSquareClick?.(square.id));
    UI.moveOptions.appendChild(option);
  });
}

/**
 * Renders the game board squares and their connections as an SVG overlay.
 */
export function renderBoard() {
  renderAvailableMoves();
  UI.boardElement.innerHTML = '';
  const oldSvg = UI.boardWrapper.querySelector('.board-connections');
  if (oldSvg) oldSvg.remove();
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'board-connections');
  UI.boardWrapper.insertBefore(svg, UI.boardElement);

  const drawnConnections = new Set();

  gameState.board.forEach((square) => {
    const squareEl = document.createElement('button');
    squareEl.type = 'button';
    squareEl.className = 'board-square';
    squareEl.id = `square-${square.id}`;
    squareEl.tabIndex = -1;
    squareEl.disabled = true;
    squareEl.setAttribute('aria-hidden', 'true');
    squareEl.style.left = `calc(${square.pos.x}% - 3%)`;
    squareEl.style.top = `calc(${square.pos.y}% - 3%)`;

    if (square.categoryIndex !== null) {
      squareEl.setAttribute('data-category-index', String(square.categoryIndex));
      squareEl.style.backgroundColor = CONFIG.CATEGORY_COLORS[square.categoryIndex];
    }

    if (square.type === CONFIG.SQUARE_TYPES.HQ) {
      squareEl.classList.add('board-square--hq');
      const iconColor = CONFIG.CATEGORY_TEXT_COLORS?.[square.categoryIndex] || '#ffffff';
      squareEl.innerHTML = `<svg class="hq-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="${iconColor}"><path d="M12 2.5l2.85 5.77 6.37.93-4.61 4.49 1.09 6.34L12 17.04l-5.7 2.99 1.09-6.34-4.61-4.49 6.37-.93z"/></svg>`;
    } else if (square.type === CONFIG.SQUARE_TYPES.ROLL_AGAIN) {
      squareEl.classList.add('board-square--roll-again');
      squareEl.innerHTML = `<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4" ry="4"></rect><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"></circle><circle cx="12" cy="12" r="1.2" fill="currentColor"></circle><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"></circle></svg>`;
    } else if (square.type === CONFIG.SQUARE_TYPES.HUB) {
      squareEl.classList.add('board-square--hub');
    } else if (square.type === CONFIG.SQUARE_TYPES.SPOKE) {
      squareEl.classList.add('board-square--spoke');
    } else if (square.type === CONFIG.SQUARE_TYPES.RING) {
      squareEl.classList.add('board-square--ring');
    }

    const moveNumber = document.createElement('span');
    moveNumber.className = 'move-number';
    moveNumber.setAttribute('aria-hidden', 'true');
    squareEl.appendChild(moveNumber);

    squareEl.addEventListener('click', () => {
      if (typeof uiHandlers.handleSquareClick === 'function') {
        uiHandlers.handleSquareClick(square.id);
      }
    });
    UI.boardElement.appendChild(squareEl);

    square.connections.forEach((connId) => {
      const key1 = `${square.id}-${connId}`;
      const key2 = `${connId}-${square.id}`;
      if (!drawnConnections.has(key1) && !drawnConnections.has(key2)) {
        const neighbor = gameState.board.find((s) => s.id === connId);
        const line = document.createElementNS(svgNS, 'line');
        line.setAttribute('x1', `${square.pos.x}%`);
        line.setAttribute('y1', `${square.pos.y}%`);
        line.setAttribute('x2', `${neighbor.pos.x}%`);
        line.setAttribute('y2', `${neighbor.pos.y}%`);
        line.setAttribute('data-from', String(square.id));
        line.setAttribute('data-to', String(connId));
        svg.appendChild(line);
        drawnConnections.add(key1);
      }
    });
  });
}

/**
 * Renders the legend showing category names and their corresponding colors.
 */
export function renderCategoryLegend() {
  UI.categoryLegend.innerHTML = '';
  pinnedLegendCategory = null;
  applyLegendHighlight(null);
  gameState.categories.forEach((cat, i) => {
    const legendItem = document.createElement('button');
    legendItem.type = 'button';
    legendItem.className = 'category-legend-item';
    legendItem.id = `legend-cat-${i}`;
    legendItem.setAttribute('aria-pressed', 'false');
    legendItem.style.setProperty?.('--cat-color', CONFIG.CATEGORY_COLORS[i]);
    const swatch = document.createElement('span');
    swatch.className = 'w-3 h-3 rounded-full';
    swatch.style.backgroundColor = CONFIG.CATEGORY_COLORS[i];
    swatch.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = cat;
    legendItem.append(swatch, label);
    legendItem.addEventListener('mouseenter', () => {
      if (pinnedLegendCategory === null) applyLegendHighlight(i);
    });
    legendItem.addEventListener('mouseleave', () => {
      if (pinnedLegendCategory === null) applyLegendHighlight(null);
    });
    legendItem.addEventListener('click', () => {
      pinnedLegendCategory = pinnedLegendCategory === i ? null : i;
      UI.categoryLegend.querySelectorAll('.category-legend-item').forEach((item, idx) => {
        item.setAttribute('aria-pressed', String(pinnedLegendCategory === idx));
      });
      applyLegendHighlight(pinnedLegendCategory);
    });
    UI.categoryLegend.appendChild(legendItem);
  });
}

/**
 * Renders player tokens on their current board positions.
 */
function getTokenStackOffsets(count) {
  if (count === 1) return [{ x: 0, y: 0 }];
  if (count === 2) return [{ x: -1.6, y: 0 }, { x: 1.6, y: 0 }];
  if (count === 3) {
    return [
      { x: 0, y: -1.5 },
      { x: -1.35, y: 1 },
      { x: 1.35, y: 1 },
    ];
  }
  if (count === 4) {
    return [
      { x: -1.25, y: -1.25 },
      { x: 1.25, y: -1.25 },
      { x: -1.25, y: 1.25 },
      { x: 1.25, y: 1.25 },
    ];
  }

  const columns = Math.min(4, Math.ceil(Math.sqrt(count * 1.2)));
  const rows = Math.ceil(count / columns);
  const columnStep = count <= 6 ? 2.5 : 2.15;
  const rowStep = count <= 6 ? 2.5 : 2.2;

  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns);
    const rowStart = row * columns;
    const itemsInRow = Math.min(columns, count - rowStart);
    const column = index - rowStart;
    return {
      x: (column - (itemsInRow - 1) / 2) * columnStep,
      y: (row - (rows - 1) / 2) * rowStep,
    };
  });
}

function applyPlayerTokenLayout(playerPositions) {
  const tokensBySquare = new Map();
  playerPositions.forEach((squareId, playerIndex) => {
    const square = gameState.board.find((item) => item.id === squareId);
    if (!square || !document.getElementById(`token-${playerIndex}`)) return;

    if (!tokensBySquare.has(squareId)) tokensBySquare.set(squareId, []);
    tokensBySquare.get(squareId).push(playerIndex);
  });

  tokensBySquare.forEach((playerIndexes, squareId) => {
    const square = gameState.board.find((item) => item.id === squareId);
    const offsets = getTokenStackOffsets(playerIndexes.length);
    playerIndexes.forEach((playerIndex, stackIndex) => {
      const tokenEl = document.getElementById(`token-${playerIndex}`);
      const offset = offsets[stackIndex];
      tokenEl.style.setProperty('--token-scale', playerIndexes.length > 6 ? '.52' : playerIndexes.length > 1 ? '.65' : '1');
      tokenEl.style.left = `${square.pos.x - 1.75 + offset.x}%`;
      tokenEl.style.top = `${square.pos.y - 1.75 + offset.y}%`;
    });
  });
}

export function renderPlayerTokens() {
  document.querySelectorAll('.player-token').forEach((token) => token.remove());
  gameState.players.forEach((player, playerIndex) => {
    const tokenEl = document.createElement('div');
    tokenEl.className = `player-token${playerIndex === gameState.currentPlayerIndex ? ' is-current' : ''}`;
    tokenEl.id = `token-${playerIndex}`;
    tokenEl.style.setProperty?.('--player-color', player.color || CONFIG.PLAYER_COLORS[playerIndex]);
    tokenEl.setAttribute('aria-hidden', 'true');
    tokenEl.textContent = player.emoji;
    UI.boardElement.appendChild(tokenEl);
  });
  applyPlayerTokenLayout(gameState.players.map((player) => player.position));
}

/**
 * Updates the entire game UI, including the current player display, scores, and tokens.
 */
export function updateUI() {
  if (
    !gameState.players ||
    gameState.players.length === 0 ||
    !gameState.board ||
    gameState.board.length === 0
  ) {
    return;
  }

  renderCategoryLegend();

  const currentPlayer = gameState.players[gameState.currentPlayerIndex];
  if (!currentPlayer) {
    return;
  }
  const isEnglish = gameState.currentLanguage === 'en';
  UI.boardElement.setAttribute(
    'aria-label',
    isEnglish ? 'Trivia board. Choose a highlighted square after rolling.' : 'Plansza Trivia. Po rzucie wybierz podświetlone pole.'
  );
  const progress = new Set(currentPlayer.wedges).size;
  const topBar = document.getElementById('game-top-bar');
  topBar?.style?.setProperty?.('--player-color', currentPlayer.color || CONFIG.PLAYER_COLORS[gameState.currentPlayerIndex]);
  UI.currentPlayerEmojiSpan.textContent = currentPlayer.emoji;
  UI.currentPlayerNameDiv.textContent = currentPlayer.name;
  UI.currentPlayerNameDiv.title = currentPlayer.name;
  UI.currentPlayerProgress.textContent = `${progress}/${gameState.categories.length}`;
  UI.currentPlayerProgress.setAttribute(
    'aria-label',
    translations.wedge_progress[gameState.currentLanguage]
      .replace('{count}', progress)
      .replace('{total}', gameState.categories.length)
  );
  if (UI.currentPlayerWedges) {
    UI.currentPlayerWedges.innerHTML = '';
    gameState.categories.forEach((cat, idx) => {
      const wedge = document.createElement('span');
      const earned = currentPlayer.wedges.includes(idx);
      wedge.className = earned ? 'category-wedge is-earned' : 'category-wedge';
      if (earned) wedge.style.setProperty?.('--wedge-color', CONFIG.CATEGORY_COLORS[idx]);
      wedge.title = cat;
      UI.currentPlayerWedges.appendChild(wedge);
    });
  }
  const turnChanged = lastTurnIndex !== null && lastTurnIndex !== gameState.currentPlayerIndex;
  if (lastTurnIndex !== gameState.currentPlayerIndex) {
    scorePage = Math.floor(gameState.currentPlayerIndex / 4);
    lastTurnIndex = gameState.currentPlayerIndex;
  }
  if (turnChanged && topBar?.classList) {
    topBar.classList.remove('turn-changed');
    void topBar.offsetWidth;
    topBar.classList.add('turn-changed');
  }
  scorePage = Math.min(scorePage, Math.floor((gameState.players.length - 1) / 4));
  updateBoardHqStates(currentPlayer);
  renderScores();
  renderPlayerTokens();
}

function renderScores() {
  const isEnglish = gameState.currentLanguage === 'en';
  UI.playerScoresContainer.setAttribute('role', 'list');
  UI.playerScoresContainer.setAttribute(
    'aria-label',
    isEnglish ? 'Player scores and collected categories' : 'Wyniki graczy i zdobyte kategorie'
  );
  UI.playerScoresContainer.innerHTML = '';

  gameState.players.slice(scorePage * 4, scorePage * 4 + 4).forEach((player, pageIndex) => {
    const playerIndex = scorePage * 4 + pageIndex;
    const scoreDiv = document.createElement('div');
    scoreDiv.className = 'player-score-card';
    if (playerIndex === gameState.currentPlayerIndex) scoreDiv.className += ' is-active';
    scoreDiv.style.setProperty?.('--player-color', player.color);
    scoreDiv.setAttribute('role', 'listitem');
    const earnedCategories = gameState.categories.filter((_, index) => player.wedges.includes(index));
    const isEnglish = gameState.currentLanguage === 'en';
    const missingCategories = gameState.categories.filter((_, index) => !player.wedges.includes(index));
    const progressLabel = isEnglish
      ? `${player.name}: ${earnedCategories.length} of ${gameState.categories.length} category wedges. Earned: ${earnedCategories.join(', ') || 'none'}. Still needed: ${missingCategories.join(', ') || 'none'}.`
      : `${player.name}: ${earnedCategories.length} z ${gameState.categories.length} kategorii. Zdobyte: ${earnedCategories.join(', ') || 'brak'}. Do zdobycia: ${missingCategories.join(', ') || 'brak'}.`;
    scoreDiv.setAttribute('aria-label', progressLabel);

    const playerLabel = document.createElement('p');
    playerLabel.className = 'font-semibold';
    playerLabel.textContent = `${player.emoji} ${player.name}`;
    playerLabel.setAttribute('aria-hidden', 'true');

    const wedgeList = document.createElement('div');
    wedgeList.setAttribute('aria-hidden', 'true');
    gameState.categories.forEach((cat, i) => {
      const hasWedge = player.wedges.includes(i);
      const wedge = document.createElement('span');
      wedge.className = hasWedge ? 'category-wedge is-earned' : 'category-wedge';
      if (hasWedge) wedge.style.setProperty?.('--wedge-color', CONFIG.CATEGORY_COLORS[i]);
      wedge.title = cat;
      wedgeList.appendChild(wedge);
    });
    if (playerIndex === gameState.currentPlayerIndex) {
      const badge = document.createElement('span');
      badge.className = 'player-turn-badge';
      badge.textContent = isEnglish ? 'Current turn' : 'Tura gracza';
      playerLabel.append(' ', badge);
    }
    scoreDiv.append(playerLabel, wedgeList);
    UI.playerScoresContainer.appendChild(scoreDiv);
  });

  renderScorePagination();
}

/*
 * Creates a smooth dice roll animation.
 * @param {number} roll - The final dice roll result (1-6).
 */
export async function animateDiceRoll(roll) {
  // Final rotations for each face to be on top
  const rotations = {
    1: { x: 0, y: 0 },
    2: { x: -90, y: 0 },
    3: { x: 0, y: 90 },
    4: { x: 0, y: -90 },
    5: { x: 90, y: 0 },
    6: { x: 0, y: 180 },
  };

  const dice = UI.diceElement;
  const target = rotations[roll];
  if (!target) return;
  const cube = dice.querySelector('.dice-cube') || dice;

  // Random spin direction
  const spinDirection = Math.random() > 0.5 ? 1 : -1;

  // Add extra full rotations (2-3 spins) to make it look like a real roll
  const extraSpins = 2 + Math.floor(Math.random() * 2);
  const directionalDelta = (from, to) => {
    const positiveDelta = ((to - from) % 360 + 360) % 360;
    if (spinDirection > 0 || positiveDelta === 0) return positiveDelta;
    return positiveDelta - 360;
  };
  const startX = diceOrientation.x;
  const startY = diceOrientation.y;
  const totalRotationX =
    startX + spinDirection * extraSpins * 360 + directionalDelta(startX, target.x);
  const totalRotationY =
    startY + spinDirection * extraSpins * 360 + directionalDelta(startY, target.y);

  // Animation duration - smooth and readable
  const duration = 1200;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Disable CSS transitions
  cube.style.transition = 'none';

  if (reduceMotion) {
    cube.style.transform = `rotateX(${target.x}deg) rotateY(${target.y}deg)`;
    diceOrientation = target;
    requestAnimationFrame(() => cube.style.removeProperty('transition'));
    return;
  }

  const startTime = performance.now();
  const cubeSize = cube.getBoundingClientRect().width || 80;

  return new Promise((resolve) => {
    function animate(currentTime) {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);

      // Smooth easing - starts fast, slows down naturally
      const eased = easeOutCubic(progress);

      // Calculate current rotation
      const currentX = startX + (totalRotationX - startX) * eased;
      const currentY = startY + (totalRotationY - startY) * eased;

      // Subtle scale effect - slight grow at start, back to normal
      const scaleProgress = Math.sin(progress * Math.PI);
      const scale = 1 + 0.08 * scaleProgress * (1 - progress);

      // Subtle lift effect
      const lift = -Math.min(12, cubeSize * 0.12) * scaleProgress * (1 - progress * 0.5);

      cube.style.transform = `
                translateY(${lift}px)
                scale(${scale})
                rotateX(${currentX}deg)
                rotateY(${currentY}deg)
            `;

      if (progress < 1) {
        requestAnimationFrame(animate);
      } else {
        // Land at the exact face orientation; the outer button keeps its presentation tilt.
        cube.style.transform = `rotateX(${target.x}deg) rotateY(${target.y}deg)`;
        cube.style.removeProperty('transition');
        diceOrientation = target;
        resolve();
      }
    }

    requestAnimationFrame(animate);
  });
}

// Smooth easing function - cubic ease out
function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Animates the player's token moving along a specified path.
 * @param {number[]} path - An array of square IDs representing the movement path.
 */
export async function animatePawnMovement(path) {
  const playerIndex = gameState.currentPlayerIndex;
  const playerPositions = gameState.players.map((player) => player.position);

  for (const squareId of path) {
    playerPositions[playerIndex] = squareId;
    applyPlayerTokenLayout(playerPositions);
    await new Promise((resolve) => setTimeout(resolve, CONFIG.ANIMATION_DELAY_MS));
  }
}
