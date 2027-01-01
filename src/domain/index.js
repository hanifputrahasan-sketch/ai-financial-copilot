// Gabungan seluruh fungsi domain; dipasang ke window.domain untuk prototype (lihat legacy/bridge.js).
import * as period from "./period.js";
import * as money from "./money.js";
import * as transaction from "./transaction.js";
import * as recipe from "./recipe.js";
import * as report from "./report.js";

export const domain = Object.freeze({ ...period, ...money, ...transaction, ...recipe, ...report });
