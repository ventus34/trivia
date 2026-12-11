let pendingCatalog;

export function loadCategoryCatalog() {
  if (!pendingCatalog) {
    pendingCatalog = fetch('databases/list.json')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status} for databases/list.json`);
        const catalog = await response.json();
        if (!Array.isArray(catalog)) throw new Error('Invalid question catalog');
        return catalog;
      })
      .finally(() => { pendingCatalog = undefined; });
  }
  return pendingCatalog;
}

export function resolveCategoryIds(ids, categories) {
  if (!Array.isArray(ids) || !Array.isArray(categories)) return [];

  const canonicalIds = new Set(categories.map((category) => category.id));
  const aliasOwners = new Map();
  for (const category of categories) {
    if (Array.isArray(category.aliases)) {
      for (const alias of category.aliases) aliasOwners.set(alias, category.id);
    }
  }

  const resolved = ids.map((id) => (canonicalIds.has(id) ? id : aliasOwners.get(id)));
  return [...new Set(resolved.filter(Boolean))];
}

export function sameCategoryIds(first, second) {
  return (
    Array.isArray(first) &&
    Array.isArray(second) &&
    first.length === second.length &&
    first.every((id, index) => id === second[index])
  );
}

export function isSelectedDatabaseReady(state) {
  return Boolean(
    state.loadedDatabase &&
    !state.isLoadingCategories &&
    state.selectedCategoryIds?.length === 6 &&
    sameCategoryIds(state.selectedCategoryIds, state.loadedCategoryIds)
  );
}
