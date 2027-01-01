import { test } from "node:test";
import assert from "node:assert/strict";
import { appReducer, initialState, navigationAction } from "../src/app/appReducer.js";
import { BOTTOM_NAV, NAV_ITEMS, PAGE, SIDEBAR_GROUPS } from "../src/app/navigation.js";

test("navigate mengganti halaman, menutup menu, dan menghapus konfirmasi", () => {
  const next = appReducer({ ...initialState, menuOpen: true, pendingLeave: {} }, { type: "navigate", to: PAGE.MENU });
  assert.equal(next.page, PAGE.MENU);
  assert.equal(next.menuOpen, false);
  assert.equal(next.pendingLeave, null);
});

test("navigate ke halaman yang sama tetap menaikkan visit", () => {
  const next = appReducer(initialState, { type: "navigate", to: initialState.page });
  assert.equal(next.visit, initialState.visit + 1);
});

test("askLeave tidak memindahkan halaman", () => {
  const next = appReducer(initialState, { type: "askLeave", pending: { to: PAGE.MENU } });
  assert.equal(next.page, initialState.page);
  assert.equal(next.pendingLeave.to, PAGE.MENU);
});

test("setiap halaman punya item navigasi dan dapat dijangkau dari sidebar", () => {
  const inSidebar = [...SIDEBAR_GROUPS.flatMap((g) => g.pages), PAGE.ACCOUNT];
  assert.deepEqual([...inSidebar].sort((a, b) => a - b), Object.values(PAGE));
  for (const id of Object.values(PAGE)) assert.ok(NAV_ITEMS[id].label);
  for (const item of BOTTOM_NAV) assert.ok(item.action || NAV_ITEMS[item.page]);
});

test("cancelLeave tanpa konfirmasi aktif tidak mengubah state", () => {
  assert.equal(appReducer(initialState, { type: "cancelLeave" }), initialState);
});

test("navigationAction meminta konfirmasi hanya bila ada perubahan dan pindah halaman", () => {
  const guard = () => ({ message: "belum disimpan", discard() {} });
  assert.equal(navigationAction(PAGE.SETTINGS, PAGE.MENU, guard).type, "askLeave");
  assert.equal(navigationAction(PAGE.SETTINGS, PAGE.SETTINGS, guard).type, "navigate");
  assert.equal(navigationAction(PAGE.SETTINGS, PAGE.MENU, () => null).type, "navigate");
});

test("toggle dan badge", () => {
  assert.equal(appReducer(initialState, { type: "toggleSidebar" }).sidebarCollapsed, true);
  assert.equal(appReducer(initialState, { type: "toggleMenu" }).menuOpen, true);
  assert.equal(appReducer(initialState, { type: "setUnread", count: 0 }), initialState);
});
