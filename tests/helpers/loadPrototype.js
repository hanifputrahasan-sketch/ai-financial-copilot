// Menjalankan prototype di node:vm dengan DOM tiruan yang menyimpan innerHTML per selector.
import vm from "node:vm";
import { PROTOTYPE_JS } from "../../src/services/prototypeSource.js";
import { domain } from "../../src/domain/index.js";
import { createLegacyData } from "../../src/legacy/dataAdapter.js";
import { createDataStore } from "../../src/store/dataStore.js";
import { createMemoryStorage } from "../../src/data/storage/localStorageAdapter.js";

process.env.TZ = "Asia/Jakarta"; // tanggal di HTML mengikuti zona waktu

export function loadPrototype(globals = {}, { storage = createMemoryStorage() } = {}) {
  const elements = new Map();
  const element = () => ({
    innerHTML: "", textContent: "", value: "", disabled: false, open: false,
    close() {}, showModal() {}, reset() {}, append() {}, setAttribute() {},
    querySelector: () => element(), querySelectorAll: () => [],
  });
  const $ = (selector) => {
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  };
  const calls = [];
  const store = {};
  const dataStore = createDataStore({ storage });
  // "Hari ini" dibekukan di tanggal data demo; tes bisa menggantinya lewat globals.appClock.
  const appClock = globals.appClock ?? (() => new Date(2026, 11, 26, 12, 0));
  const context = {
    domain,
    appClock,
    appData: createLegacyData(dataStore, { now: appClock }),
    document: {
      querySelector: $, querySelectorAll: () => [], addEventListener() {},
      createElement: element, body: { dataset: {}, append() {} },
    },
    f: element(), err: element(), dlg: element(), cf: element(), dr: element(),
    addEventListener() {}, setTimeout: () => 0, innerWidth: 1366,
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
    appShell: { navigate: (id) => calls.push(id), toggleMenu() {}, setUnread() {} },
    ...globals,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(PROTOTYPE_JS, context);
  const run = (code) => vm.runInContext(code, context);
  return { context, calls, run, $, dataStore, storage };
}
