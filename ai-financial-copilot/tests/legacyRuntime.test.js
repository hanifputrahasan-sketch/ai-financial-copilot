// Menjalankan prototype asli di node:vm dengan DOM tiruan minimal.
// Yang diuji adalah kontrak React <-> prototype, bukan tampilan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPrototype } from "./helpers/loadPrototype.js";
import { domain } from "../src/domain/index.js";
import { PROTOTYPE_JS } from "../src/services/prototypeSource.js";
import { mountPrototypeRuntime } from "../src/services/prototypeRuntime.js";
import { exposeShell, legacy } from "../src/legacy/bridge.js";

test("prototype menyediakan kontrak window.legacyApp", () => {
  const { context } = loadPrototype();
  for (const name of ["renderPage", "getLeaveGuard", "openTransactionForm"]) {
    assert.equal(typeof context.legacyApp[name], "function", name);
  }
});

test("go() milik prototype hanya meneruskan ke React", () => {
  const { calls, run } = loadPrototype();
  run("go(4)");
  assert.deepEqual(calls, [4]);
  assert.equal(run("page"), 0);
});

for (const [page, edit] of [
  [7, "SET.set('tz','Asia/Makassar')"],
  [8, "BP.set('name','Toko Uji')"],
  [9, "AC.set('name','Nama Uji')"],
]) {
  test(`halaman ${page}: guard muncul setelah diubah dan hilang setelah dibuang`, () => {
    const { context, run } = loadPrototype();
    assert.equal(context.legacyApp.getLeaveGuard(page), null);
    run(edit);
    const guard = context.legacyApp.getLeaveGuard(page);
    assert.ok(guard.message);
    guard.discard();
    assert.equal(context.legacyApp.getLeaveGuard(page), null);
  });
}

test("prototype tidak menyentuh elemen milik React", () => {
  assert.doesNotMatch(PROTOTYPE_JS, /#side|#bot\b|\.shade|#stip|body\.classList/);
});

test("runtime hanya menyuntikkan script sekali walau dipanggil dua kali (StrictMode)", () => {
  const appended = [];
  const byId = new Map();
  const create = () => ({ innerHTML: "", setAttribute() {} });
  globalThis.document = {
    getElementById: (id) => byId.get(id) ?? null,
    createElement: create,
    body: {
      appendChild(el) {
        appended.push(el);
        byId.set(el.id, el);
      },
    },
  };
  try {
    mountPrototypeRuntime("/* sumber */");
    mountPrototypeRuntime("/* sumber */");
  } finally {
    delete globalThis.document;
  }
  assert.equal(appended.filter((el) => el.id === "prototype-runtime-script").length, 1);
});

test("bridge aman dipanggil sebelum runtime siap", () => {
  globalThis.window = {};
  try {
    assert.equal(legacy.getLeaveGuard(7), null);
    assert.doesNotThrow(() => legacy.renderPage(1));
    assert.doesNotThrow(() => legacy.openTransactionForm());
    const shell = {};
    exposeShell(shell);
    assert.equal(globalThis.window.appShell, shell);
  } finally {
    delete globalThis.window;
  }
});

test("prototype memakai fungsi domain yang sama, bukan salinannya", () => {
  const { run } = loadPrototype();
  for (const [alias, name] of [["cost", "ingredientCost"], ["hpp", "recipeCost"], ["rp", "rp"], ["chg", "change"], ["summarize", "summarize"]]) {
    assert.equal(run(alias), domain[name], alias);
  }
  assert.doesNotMatch(PROTOTYPE_JS, /CONV\[|toLocaleString\("id-ID",\{maximumFractionDigits:1\}\)\+"%"|x\.k=="Kemasan"/);
});
