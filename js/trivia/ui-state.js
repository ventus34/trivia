/**
 * @file ui-state.js
 * Subscribes UI updates to store events.
 */

import { subscribe } from './store.js';
import { updateUI, renderCategoryLegend } from './ui-board.js';
import { renderSelectedCategoriesPreview } from './ui-setup.js';

/**
 * Wires UI updates to store events.
 */
export function setupStateSubscriptions() {
  return subscribe((event) => {
    if (event && event.startsWith('state:')) {
      updateUI();
    }
    if (event === 'categories:update') {
      renderCategoryLegend();
    }
    if (event === 'state:category-selection' || event === 'state:database-loaded') {
      renderSelectedCategoriesPreview();
    }
  });
}
