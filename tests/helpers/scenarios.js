// Skenario characterization. Setiap entri dievaluasi di prototype yang baru dimuat.
import { createHash } from "node:crypto";

const ing = (o) => JSON.stringify({ n: "Bahan", u: "kilogram", price: 150000, qty: 10, ...o });
const COSTS = [
  [{}, 100, "gram"], [{}, 2, "kilogram"], [{ u: "gram" }, 0.5, "kilogram"], [{ u: "liter" }, 30, "ml"],
  [{ u: "ml" }, 0.25, "liter"], [{ u: "pcs", price: 60000, qty: 30 }, 1, "pcs"], [{ price: 100, qty: 3, u: "gram" }, 1, "gram"],
  [{ price: 50, qty: 100, u: "gram" }, 1, "gram"], [{}, 0, "gram"], [{}, -1, "gram"], [{}, "", "gram"], [{}, "5", "gram"],
  [{}, 1, "pcs"], [{ price: null }, 1, "kilogram"], [{ qty: 0 }, 1, "kilogram"], [{ del: true }, 1, "kilogram"],
];
const ROWS = JSON.stringify([
  { v: 1000000, k: "Penjualan" }, { v: -250000, k: "Bahan baku" }, { v: -50000, k: "Kemasan" },
  { v: -100000, k: "Gaji karyawan" }, { v: 0, k: "Lainnya" }, { v: 20000, k: "Bahan baku" },
]);
const pure = {
  biayaDanMasalah: `[${COSTS.map(([g, q, u]) => `[cost(${ing(g)},${JSON.stringify(q)},'${u}'), why(${ing(g)},${JSON.stringify(q)},'${u}')]`)}]`,
  hppPerMenu: "M.map(m=>[m.n,hpp(m),miss(m)])",
  resepKosong: "[hpp({r:[]}),miss({r:[]})]",
  agregasi: `[true,false].map(e=>{L.est=e;return [agg(${ROWS}),agg([])]})`,
  perubahan: "[[110,100],[90,100],[-50,-100],[50,-100],[1,0],[1,null],[null,1],[0,5]].map(a=>chg(...a))",
  format: "[[0,1500000,-2500,999.5].map(rp),[null,0,12.345,33.333,100].map(pct),[null,0,35,35.1,45,45.1].map(stat)]",
  tanggal: "[day('2026-12-01',-1),day('2026-02-28',1),day('2026-12-31',1),tgl('2026-12-05'),meta(['','A · B · C'])]",
  periode: "Object.keys(PR).map(p=>{L.per=p;L.a='2026-12-10';L.b='2026-12-16';const o=now();return [p,range(),o.rows.length,o.A,o.B,cats(o),buckets(o)]})",
  periodeDashboard: "[['2026-12-26','2026-12-26'],['2026-12-20','2026-12-26'],['2026-11-27','2026-11-30']].map(([a,b])=>[between(a,b).map(x=>[x.i,x.d,x.v,x.k,x.m]),agg(between(a,b))])",
  foodCost: "['7 hari terakhir','Bulan ini','Bulan sebelumnya'].map(p=>{K.p=p;return M.map(calc).map(x=>[x.n,x.h,x.f,x.g,x.st,x.sold])})",
  jawabanAI: "QL.map(q=>answer(q))",
  insightLaporan: "(()=>{const o=now();return insights(o)})()",
  laporan: "['Laba Rugi','Arus Kas','Pengeluaran'].map(t=>{L.tab=t;return report()})",
};

// HTML hasil render: disimpan sebagai hash agar fixture tetap kecil.
const SELECTORS = ["#main", "#stats", "#types", "#res", "#fc", "#lk", "#nl", "#mg", "#it"];
const views = {
  ...Object.fromEntries([0, 1, 3, 5, 6].map((i) => [`halaman${i}`, `page=${i};render()`])),
  dashboard7Hari: "per='7 Hari';mode='Laba';tab='Menu';render()",
  dashboardBulanLalu: "per='Bulan Lalu';tab='Pengeluaran';render()",
  menuDaftar: "page=2;mt='Daftar Menu';render()",
  menuBahan: "page=2;mt='Bahan Baku';render()",
  menuResep: "page=2;mt='Resep';render()",
  laporanLabaRugi: "page=4;render()",
  laporanTanpaHpp: "L.est=false;page=4;render()",
  laporanArusKas: "L.tab='Arus Kas';page=4;render()",
  laporanPengeluaran: "L.tab='Pengeluaran';page=4;render()",
  laporanKustom: "L.per='Rentang Kustom';L.a='2026-11-05';L.b='2026-11-20';page=4;render()",
};
const drawers = {
  // 'gross' sengaja tidak direkam: rinciannya salah sebelum Fase 1.2.4 (diuji di stabilization.test.js).
  drillSelainGross: "for(const k of ['inc','out','hpp','opex','net','cash']){drill(k);$('#log').innerHTML+=dr.innerHTML}",
  detailFoodCost: "M.forEach((m,i)=>{fcDetail(i);$('#log').innerHTML+=dr.innerHTML})",
  detailMenu: "M.forEach((m,i)=>{mDetail(i);$('#log').innerHTML+=dr.innerHTML})",
  konteksAI: "$('#log').innerHTML=ctx()+extras()",
};

// Fase 1.2.3: dua tombol Hapus kini memanggil fungsi berbasis ID. Hanya string handler itu yang
// dipetakan ke bentuk lama, sehingga fixture tetap rekaman asli dan selisih lain tetap tertangkap.
const legacyHandlers = (html) =>
  html
    .replace(/onclick="delM\((\d+)\)"/g, `onclick="sure('Menu dan resepnya akan dihapus.',()=>M.splice($1,1))"`)
    .replace(/onclick="delR\((\d+)\)"/g, `onclick="sure('Resep menu ini akan dihapus.',()=>M[$1].r=[])"`);

const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);
// Lewat JSON agar objek dari realm vm bisa dibandingkan.
const plain = (value) => JSON.parse(JSON.stringify(value));

export function characterize(load) {
  const result = {};
  for (const [name, code] of Object.entries(pure)) result[name] = plain(load().run(code));
  for (const [name, code] of Object.entries(views)) {
    const app = load();
    app.run(code);
    result[name] = Object.fromEntries(SELECTORS.map((s) => [s, hash(legacyHandlers(app.$(s).innerHTML))]).filter(([s]) => app.$(s).innerHTML));
  }
  for (const [name, code] of Object.entries(drawers)) {
    const app = load();
    app.run(code);
    result[name] = hash(app.$("#log").innerHTML);
  }
  return result;
}
