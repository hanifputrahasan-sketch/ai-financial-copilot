import { aggregateTransactions, calcMenuHpp, chg, metaTx } from '../utils/financeCalc';
import { pct, rp } from '../utils/formatters';

export const COPILOT_QUESTIONS = {
  'Analisis Keuangan': ['Analisis kondisi keuangan bulan ini', 'Mengapa keuntungan bisnis saya menurun?', 'Bagaimana tren pendapatan bisnis saya?'],
  'Analisis Pengeluaran': ['Apa pengeluaran terbesar bisnis saya?', 'Bagaimana cara mengurangi biaya operasional?', 'Kategori pengeluaran apa yang perlu diperhatikan?'],
  'Analisis Menu': ['Menu apa yang paling menguntungkan?', 'Menu mana yang memiliki food cost tinggi?', 'Apakah harga jual menu saya sudah sesuai?'],
  'Strategi Bisnis': ['Berikan rekomendasi untuk meningkatkan keuntungan', 'Apa yang harus saya prioritaskan bulan ini?', 'Bantu saya menentukan target penjualan'],
};

export const COPILOT_QUESTION_LIST = Object.values(COPILOT_QUESTIONS).flat();

export const COPILOT_TITLES = [
  'Analisis Keuangan Desember', 'Analisis Penurunan Keuntungan', 'Tren Pendapatan', 'Evaluasi Pengeluaran Terbesar',
  'Efisiensi Biaya Operasional', 'Kategori Perlu Diperhatikan', 'Analisis Profit Menu', 'Evaluasi Food Cost',
  'Evaluasi Harga Jual', 'Strategi Meningkatkan Keuntungan', 'Prioritas Bulan Ini', 'Target Penjualan',
];

export const COMMAND_EXTRACTIONS = {
  'Terjual 12 es teh 5 ribu per gelas': { t: 'Pemasukan', n: 60000, k: 'Penjualan', s: 'Penjualan 12 es teh' },
  'Belanja gula dan susu 150 ribu': { t: 'Pengeluaran', n: 150000, k: 'Bahan baku', s: 'Belanja gula dan susu' },
};

export const QUICK_ANSWERS = {
  'Berapa laba bulan ini?': 'Laba bersih 1–26 Desember Rp12.850.000, naik 8% dari Rp11.900.000 pada 1–26 November.',
  'Pengeluaran apa yang terbesar?': 'Bahan baku: Rp18.600.000 atau 56,8% dari pengeluaran 1–26 Desember. Ini pembelian stok, belum tentu seluruhnya terpakai.',
  'Menu mana marginnya tertinggi?': 'Dari menu yang bisa dihitung, Nasi Goreng Kampung: estimasi margin Rp15.200 per porsi. Soto Betawi belum dapat dihitung.',
};

export function buildBusinessFacts(transactions, menus, foodCostThreshold = 35) {
  const between = (a, b) =>
    transactions
      .map((t, i) => ({ i, t, d: t[5].slice(0, 10), v: t[2], k: metaTx(t)[0], m: metaTx(t)[1] }))
      .filter((x) => x.d >= a && x.d <= b);

  const r = between('2026-12-01', '2026-12-26');
  const A = aggregateTransactions(r, true);
  const B = aggregateTransactions(between('2026-11-01', '2026-11-26'), true);

  const catsOf = (rows) => {
    const u = {};
    rows.filter((x) => x.v < 0).forEach((x) => {
      u[x.k] = (u[x.k] || 0) - x.v;
    });
    return Object.entries(u).sort((a, b) => b[1] - a[1]);
  };

  const c = catsOf(r);
  const p = Object.fromEntries(catsOf(between('2026-11-01', '2026-11-26')));

  const all = menus.map((m) => {
    const h = calcMenuHpp(m);
    const f = h == null ? null : (h / m.p) * 100;
    return { m, n: m.n, p: m.p, h, f, g: h == null ? null : m.p - h };
  });

  return {
    r,
    A,
    B,
    c,
    p,
    ok: all.filter((x) => x.h != null),
    no: all.filter((x) => x.h == null),
    foodCostThreshold,
  };
}

export function answerCopilotQuestion(q, facts) {
  const clean = q.trim().replace(/\.$/, '').toLowerCase();
  const k = COPILOT_QUESTION_LIST.findIndex((x) => x.toLowerCase() === clean) + (/kondisi keuangan bisnis saya bulan ini/i.test(q) ? 1 : 0);
  const { r, A, B, c, p, ok, no, foodCostThreshold: lo } = facts;

  if (k < 0) {
    return {
      t: 'Prototype ini hanya mengenali pertanyaan contoh, jadi saya tidak menebak jawabannya. Silakan pilih salah satu pertanyaan cepat.',
      sum: [],
      rec: [],
    };
  }

  const up = (v, prev) => {
    const d = chg(v, prev);
    return d == null ? '' : `${d >= 0 ? 'naik' : 'turun'} ${pct(Math.abs(d))}`;
  };

  const profit = A.inc - A.out;
  const before = B.inc - B.out;
  const mg = [...ok].sort((a, b) => b.g - a.g);
  const hi = [...ok].filter((x) => x.f > lo).sort((a, b) => b.f - a.f);
  const menuNote = no.length ? ` ${no.map((x) => x.n).join(', ')} belum dapat dihitung.` : '';
  const top = c[0] || ['—', 0];
  const list = (a) => a.join('; ') || 'tidak ada';
  const base = [
    ['Pendapatan', `${rp(A.inc)}, ${up(A.inc, B.inc)}`],
    ['Pengeluaran', `${rp(A.out)}, ${up(A.out, B.out)}`],
    ['Laba (estimasi)', `${rp(profit)}, ${up(profit, before)}`],
  ];

  const make = (t, find, rec, includeBase = true) => ({
    t,
    sum: includeBase ? [...base, ['Temuan utama', find]] : [['Temuan utama', find]],
    rec,
  });

  const handlers = [
    () => make('Pendapatan dan laba bulan ini lebih tinggi daripada periode yang sama bulan lalu. Pengeluaran bahan baku tetap perlu diperhatikan.', `${top[0]} adalah biaya terbesar`, ['Evaluasi biaya bahan baku', 'Perhatikan menu dengan food cost tinggi', 'Pantau pengeluaran operasional']),
    () => make(profit >= before ? 'Menurut data, keuntungan tidak menurun. Laba estimasi justru lebih tinggi, walau pengeluaran tumbuh sedikit lebih cepat daripada pendapatan.' : 'Laba turun karena perubahan pendapatan tidak mengimbangi pengeluaran.', `${top[0]} ${up(top[1], p[top[0]])}`, ['Bandingkan harga beli bahan antarpemasok', 'Cek sisa stok sebelum belanja']),
    () => make('Pendapatan per minggu bulan ini: ' + [[1, 7], [8, 14], [15, 21], [22, 26]].map(([a, b]) => `${a}–${b} Des ${rp(aggregateTransactions(r.filter((x) => +x.d.slice(8) >= a && +x.d.slice(8) <= b), true).inc)}`).join(', ') + '. Periode terakhir baru 5 hari, jadi belum setara.', `Total pendapatan ${up(A.inc, B.inc)}`, ['Bandingkan lagi setelah minggu penuh']),
    () => make(`Pengeluaran terbesar adalah ${top[0]}: ${rp(top[1])} atau ${pct((top[1] / A.out) * 100)} dari total.`, list(c.slice(0, 3).map((x) => `${x[0]} ${rp(x[1])}`)), ['Tinjau rincian di Laporan Keuangan'], false),
    () => make(`Beban operasional (di luar bahan baku dan kemasan) ${rp(A.opex)}, ${up(A.opex, B.opex)}.`, list(c.filter((x) => !['Bahan baku', 'Kemasan'].includes(x[0])).slice(0, 3).map((x) => `${x[0]} ${rp(x[1])}`)), ['Catat pemakaian listrik dan gas tiap minggu', 'Sesuaikan jadwal kerja dengan jam ramai'], false),
    () => {
      const g = c.filter((x) => p[x[0]]).sort((a, b) => chg(b[1], p[a[0]]) - chg(a[1], p[a[0]]))[0] || top;
      return make(`Kenaikan persentase terbesar ada pada ${g[0]}: ${rp(g[1])}, ${up(g[1], p[g[0]])}. ${top[0]} tetap nominal terbesar.`, `${g[0]} dan ${top[0]}`, ['Periksa transaksi pada kedua kategori'], false);
    },
    () => make(mg[0] ? `Per porsi, ${mg[0].n} punya estimasi margin kotor tertinggi: ${rp(mg[0].g)}.${menuNote}` : 'Belum ada menu dengan data lengkap.', list(mg.slice(0, 3).map((x) => `${x.n} ${rp(x.g)}`)), ['Utamakan menu bermargin baik saat promosi'], false),
    () => make(`Menu dengan food cost di atas batas ${lo}%: ${list(hi.map((x) => `${x.n} ${pct(x.f)}`))}.${menuNote}`, hi[0] ? `Tertinggi: ${hi[0].n}` : 'Semua terkendali', ['Tinjau takaran dan harga bahan'], false),
    () => make(`Saya tidak punya data harga pesaing atau daya beli, jadi hanya bisa menilai dari biaya bahan. Agar food cost ${lo}%, harga acuannya: ${list(hi.map((x) => `${x.n} sekitar ${rp(Math.ceil((x.h / lo) * 100 / 500) * 500)} (kini ${rp(x.p)})`))}.${menuNote}`, 'Ini acuan hitungan, bukan harga yang disarankan pasti', ['Uji perubahan harga bertahap', 'Pertimbangkan penyesuaian takaran'], false),
    () => make('Peluang utama ada pada biaya bahan dan menu dengan food cost tinggi.', hi[0] ? `${hi[0].n} food cost ${pct(hi[0].f)}` : `${top[0]} biaya terbesar`, ['Evaluasi harga atau takaran menu tersebut', `Promosikan ${mg[0] ? mg[0].n : 'menu bermargin baik'}`, 'Tekan pemborosan bahan']),
    () => make('Tiga prioritas yang disarankan sampai akhir bulan:', `${top[0]} menyerap ${pct((top[1] / A.out) * 100)} pengeluaran`, ['1. Cek stok dan harga bahan baku', '2. Tinjau menu dengan food cost tinggi', '3. Lengkapi resep yang belum dapat dihitung']),
    () => make(`Rata-rata pendapatan ${rp(Math.round(A.inc / 26))} per hari. Sebagai contoh, target 5% di atasnya adalah ${rp(Math.round((A.inc / 26) * 1.05 / 1000) * 1000)} per hari. Ini bukan prediksi.`, 'Target perlu disesuaikan dengan kapasitas dapur', ['Pantau pencapaian tiap minggu'], false),
  ];

  return handlers[k]();
}
