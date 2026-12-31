// Dashboard, Laporan, dan AI Co-Pilot memakai periode yang sama dari domain/period.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPrototype } from "./helpers/loadPrototype.js";

const at = (y, m, d) => () => new Date(y, m - 1, d, 12, 0);
const tx = (date, type, amount, description = "Uji") => ({
  date: `${date}T10:00`, type, amount, description, method: "Tunai", source: "Manual",
  category: type === "income" ? "Penjualan" : "Lainnya",
});

function open(now, added = []) {
  const app = loadPrototype({ appClock: now });
  for (const data of added) assert.ok(app.dataStore.addTransaction(data).ok);
  app.run("hydrate()");
  app.html = (page) => (app.run(`page=${page};render()`), app.$("#main").innerHTML);
  return app;
}
const plain = (value) => JSON.parse(JSON.stringify(value));

const January = () =>
  open(at(2027, 1, 10), [
    tx("2027-01-01", "income", 1000000, "Awal bulan"),
    tx("2027-01-10", "income", 500000, "Hari ini"),
    tx("2027-01-05", "expense", 200000),
    tx("2027-01-11", "income", 999, "Besok"),
  ]);

test("ketiganya memakai rentang yang sama untuk setiap preset", () => {
  const app = January();
  for (const [dash, report] of [["Hari Ini", "Hari Ini"], ["7 Hari", "7 Hari Terakhir"], ["Bulan Ini", "Bulan Ini"], ["Bulan Lalu", "Bulan Lalu"]]) {
    app.run(`per='${dash}'`);
    const fromDashboard = plain(app.run("currentPeriod()"));
    assert.equal(app.run("L.per"), report);
    app.run(`L.per='${report}'`);
    assert.deepEqual(plain(app.run("currentPeriod()")), fromDashboard);
    assert.deepEqual(plain(app.run("range()")), [fromDashboard.startDate, fromDashboard.endDate, fromDashboard.previousStartDate, fromDashboard.previousEndDate]);
    const inc = app.run("now().A.inc");
    assert.equal(app.run("facts().A.inc"), inc);
    assert.equal(app.run("dashData().v[0]"), inc);
  }
});

test("transaksi setelah 26 Desember 2026 dihitung, batas awal dan akhir ikut", () => {
  const app = January();
  assert.deepEqual(plain(app.run("[now().A.inc, now().A.out]")), [1500000, 200000]);
  assert.match(app.html(0), /Rp1\.500\.000/);
  assert.match(app.html(0), /Kedai Rasa Nusantara, 10 Januari 2027/);
  assert.match(app.html(0), /1–10 Januari 2027/);
  assert.match(app.run("ctx()"), /1–10 Jan 2027[\s\S]*Rp1\.500\.000/);
  assert.match(app.run("answer(QL[0])").sum[0][1], /^Rp1\.500\.000/);
});

test("periode kustom lintas tahun dipakai ketiganya", () => {
  const app = January();
  app.run("per='Kustom';L.a='2026-12-26';L.b='2027-01-01'");
  const expected = app.run("rowsBetween(tx,'2026-12-26','2027-01-01').length");
  assert.equal(app.run("now().rows.length"), expected);
  assert.equal(app.run("facts().r.length"), expected);
  assert.equal(app.run("L.per"), "Rentang Kustom");
  assert.match(app.html(0), /26 Desember 2026–1 Januari 2027/);
  assert.match(app.run("ctx()"), /26 Des 2026–1 Jan 2027/);
});

test("rentang kustom tidak valid ditolak dan nilai lama dipertahankan", () => {
  const app = January();
  app.run("per='Kustom';L.a='2027-01-01';L.b='2027-01-05'");
  app.run("globalThis.el={value:'2026-12-01'};setDate('b',el)");
  assert.equal(app.run("L.b"), "2027-01-05");
  assert.equal(app.run("el.value"), "2027-01-05");
});

test("periode kosong: tanpa NaN, error, atau klaim fiktif", () => {
  const app = open(at(2027, 6, 15));
  for (const name of ["Hari Ini", "7 Hari Terakhir", "Bulan Ini", "Bulan Lalu"]) {
    app.run(`L.per='${name}'`);
    const output = [
      app.html(0), app.html(5), app.run("ctx()+extras()"),
      app.run("JSON.stringify([QL.map(q=>answer(q)),QA['Berapa laba bulan ini?'],QA['Pengeluaran apa yang terbesar?']])"),
      app.run("page=4;render();drawL();JSON.stringify([report(),insights(now())])"),
      app.$("#lk").innerHTML,
    ].join(" ");
    assert.doesNotMatch(output, /NaN|undefined|Infinity/, name);
    assert.doesNotMatch(output, /lebih tinggi|masih untung|biaya terbesar|target 5%/, name);
    for (const i of [0, 1, 2, 3, 4, 5, 10, 11]) assert.match(app.run(`answer(QL[${i}]).t`), /^Belum ada transaksi pada /, `${name} ${i}`);
  }
});

test("tanpa data periode sebelumnya: tidak ada perbandingan karangan", () => {
  const app = open(at(2027, 6, 15), [tx("2027-06-02", "income", 700000)]);
  assert.match(app.run("answer(QL[0]).t"), /belum tersedia/);
  assert.match(app.run("QA['Berapa laba bulan ini?']"), /belum tersedia/);
  assert.match(app.run("answer(QL[3]).t"), /Belum ada pengeluaran/);
  const all = app.run("JSON.stringify(QL.map(q=>answer(q)))") + app.run("extras()") + app.html(0).replace(/<section class="aa">[\s\S]*?<\/section>/, ""); // kartu contoh statis
  assert.doesNotMatch(all, /NaN|naik \d|turun \d|lebih tinggi|, "/);
});

test("tanggal cetak, default form, dan filter Transaksi mengikuti hari ini", () => {
  const app = January();
  assert.deepEqual(plain(app.run("report().R[1]")), ["Dibuat", "10 Jan 2027"]);
  assert.deepEqual(plain(app.run("[F.from,F.to]")), ["2027-01-01", "2027-01-31"]);
  app.run("f.elements={d:{value:''},t:{value:'Pemasukan'}};openForm({})");
  assert.equal(app.run("f.elements.d.value"), "2027-01-10T12:00");
  app.run("page=1;render();drawList()");
  assert.match(app.$("#res").innerHTML, /10 Jan 2027/);
  assert.doesNotMatch(app.$("#res").innerHTML, /2026/);
});

test("Saldo kas tidak dikarang karena saldo awal belum dicatat", () => {
  const app = January();
  assert.equal(app.run("dashData().v[3]"), null);
  assert.match(app.html(0), /Saldo awal belum dicatat/);
});
