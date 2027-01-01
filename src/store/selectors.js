// Hasil disimpan per array sumber: sumber sama -> referensi sama (aman untuk useSyncExternalStore).
const cache = new WeakMap();
function active(records) {
  if (!cache.has(records)) cache.set(records, records.filter((r) => !r.deleted));
  return cache.get(records);
}

export const selectTransactions = (s) => s.transactions;
export const selectActiveMenus = (s) => active(s.menus);
export const selectActiveIngredients = (s) => active(s.ingredients);
export const selectBusiness = (s) => s.business;
export const selectStatus = (s) => s.status;
