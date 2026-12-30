// Gabungan seluruh fungsi domain; dipasang ke window.domain untuk prototype (lihat legacy/bridge.js).
import * as money from "./money.js";
import * as transaction from "./transaction.js";
import * as recipe from "./recipe.js";
import * as report from "./report.js";

export const domain = Object.freeze({ ...money, ...transaction, ...recipe, ...report });
