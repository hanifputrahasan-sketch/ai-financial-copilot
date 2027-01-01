// CRUD lewat handler prototype yang asli, lalu "refresh" dengan prototype baru di storage yang sama.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPrototype } from "./helpers/loadPrototype.js";
import { createMemoryStorage } from "../src/data/storage/localStorageAdapter.js";
import { PROTOTYPE_JS } from "../src/services/prototypeSource.js";

const submit = (values) => {
  const entries = JSON.stringify(Object.entries(values));
  return `globalThis.FormData=function(){return ${entries}};f.onsubmit({preventDefault(){}})`;
};
const values = { t: "Pemasukan", n: "150000", d: "2026-12-26T10:00", k: "Penjualan", m: "Tunai", s: "Uji simpan", c: "" };

test("tambah, edit, dan hapus transaksi bertahan setelah refresh", () => {
  const storage = createMemoryStorage();
  const first = loadPrototype({}, { storage });
  first.run(submit(values));
  const id = first.run("tx[0].id");

  const second = loadPrototype({}, { storage });
  assert.equal(second.run("tx[0].id"), id);
  assert.equal(second.run("tx[0][0]"), "Uji simpan");

  second.run(`openForm({},txAt('${id}'));${submit({ ...values, s: "Diubah" })}`);
  assert.equal(second.run("tx[0].id"), id);
  assert.equal(second.run("tx[0][0]"), "Diubah");
  assert.equal(second.run("tx.length"), 172);

  second.run(`removeTx('${id}')`);
  assert.equal(loadPrototype({}, { storage }).run(`txAt('${id}')`), -1);
});

test("hapus resep, ganti nama menu, dan profil bertahan setelah refresh", () => {
  const storage = createMemoryStorage();
  const app = loadPrototype({}, { storage });
  app.run("appData.saveMenu(M[0].id,{n:'Nasi Goreng Baru',c:'Makanan',d:'',p:22000,a:true,img:M[0].img});hydrate()");
  app.run("appData.saveRecipe(M[1].id,[]);hydrate()");
  app.run("appData.saveBusiness({...appData.loadBusiness(),name:'Toko Uji'})");

  const again = loadPrototype({}, { storage });
  assert.equal(again.run("M[0].n"), "Nasi Goreng Baru");
  assert.equal(again.run("calc(M[0]).sold"), 540, "porsi terjual mengikuti ID, bukan nama");
  assert.equal(again.run("M[1].r.length"), 0);
  assert.equal(again.run("appData.loadBusiness().name"), "Toko Uji");
});

test("bahan yang dihapus tetap tampil sebagai dihapus di resep setelah refresh", () => {
  const storage = createMemoryStorage();
  const app = loadPrototype({}, { storage });
  const name = app.run("I[0].n");
  app.run("appData.deleteIngredient(I[0].id);hydrate()");

  const again = loadPrototype({}, { storage });
  assert.ok(!again.run(`I.some(g=>g.n==='${name}')`));
  assert.equal(again.run("hpp(M[0])"), null);
  assert.match(again.run("miss(M[0])"), new RegExp(`${name} sudah dihapus`));
});

test("prototype tidak lagi menyimpan data sendiri", () => {
  assert.doesNotMatch(PROTOTYPE_JS, /localStorage|\bSOLD\b|tx\.(push\(\[|splice|unshift)|M\.(splice|push\(\{)|I\.(splice|push\(o)/);
});
