/**
 * @file ui.js
 * Facade for trivia UI modules.
 */

import { setState } from './state.js';
import { registerUIHandlers } from './ui-handlers.js';
export { setupGameMenu } from './ui-menu.js';
export {
  promptCategoryChoice,
  showVerificationPopup,
  setAnswerVerdict,
  closePopupAndContinue,
  showModal,
  hideModal,
} from './ui-modals.js';
export {
  autoResizeTextarea,
  setLanguage,
  updateDescriptions,
  updateCategoryInputs,
  updatePlayerNameInputs,
  shufflePlayerEntries,
  updateQuickStartCard,
  loadAllCategories,
  renderSelectedCategoriesPreview,
  renderCategorySelectionGrid,
  applyCategorySelectionPreset,
  applyRandomCategorySelection,
  clearCategorySelection,
  clearAllCategories,
  currentWizardStep,
  goToWizardStep,
  validateStep3NextButton,
} from './ui-setup.js';

export { registerUIHandlers };
/**
 * Updates the model selection in the game state.
 * @param {string} modelId - The ID of the selected model.
 * @param {string} type - The type of model ('question', 'explanation', or 'category').
 */
export function updateModelSelection(modelId, type) {
  if (type === 'question') {
    setState({ selectedQuestionModel: modelId }, 'state:model');
  } else if (type === 'explanation') {
    setState({ selectedExplanationModel: modelId }, 'state:model');
  } else if (type === 'blueprint') {
    setState({ selectedBlueprintModel: modelId }, 'state:model');
  } else if (type === 'category') {
    setState({ selectedCategoryModel: modelId }, 'state:model');
  }
}
