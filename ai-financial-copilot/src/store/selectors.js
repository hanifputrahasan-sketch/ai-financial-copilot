const active = (records) => records.filter((r) => !r.deleted);

export const selectTransactions = (s) => s.transactions;
export const selectActiveMenus = (s) => active(s.menus);
export const selectActiveIngredients = (s) => active(s.ingredients);
export const selectBusiness = (s) => s.business;
export const selectStatus = (s) => s.status;
