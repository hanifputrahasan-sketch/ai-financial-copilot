export const PERIOD_SUMMARY = {
  'Hari Ini': { r: '26 Desember 2026', vs: '25 Des', v: [1880000, 900000, 980000, 18420000], c: [-16.4, -35.7, 15.3, 5.6] },
  '7 Hari': { r: '20–26 Desember 2026', vs: '13–19 Des', v: [13170000, 9100000, 4070000, 18420000], c: [6.2, -3.2, 35.7, 28.4], x: [20, 21, 22, 23, 24, 25, 26], i: [2150, 1620, 1600, 1720, 1950, 2250, 1880], e: [1300, 1900, 1100, 1050, 1450, 1400, 900] },
  'Bulan Ini': { r: '1–26 Desember 2026', vs: '1–26 Nov', v: [45600000, 32750000, 12850000, 18420000], c: [9.1, 9.5, 8, 21.2], x: ['1–7', '8–14', '15–21', '22–26'], i: [11250, 12100, 12850, 9400], e: [8300, 8950, 9600, 5900] },
  'Bulan Lalu': { r: '1–30 November 2026', vs: 'Oktober', v: [48200000, 34900000, 13300000, 15200000], c: [4.3, 2, 10.8, 9.4], x: ['1–7', '8–14', '15–21', '22–30'], i: [11000, 11400, 11600, 14200], e: [8000, 8300, 8700, 9900] },
};

export const BENCHMARK_SERIES = {
  'Hari Ini': { q: [2250000, 1400000, 850000, 17440000] },
  '7 Hari': { q: [12400000, 9400000, 3000000, 14350000], p: [850, -280, 500, 670, 500, 850, 980] },
  'Bulan Ini': { q: [41800000, 29900000, 11900000, 15200000], p: [2950, 3150, 3250, 3500] },
  'Bulan Lalu': { q: [46200000, 34200000, 12000000, 13900000], p: [3000, 3100, 2900, 4300] },
};

export const EXPENSE_CATEGORIES = [
  ['Bahan baku', 18600000, '56,8'],
  ['Gaji karyawan', 7000000, '21,4'],
  ['Sewa tempat', 3500000, '10,7'],
  ['Listrik, air, gas', 1900000, '5,8'],
  ['Kemasan', 1150000, '3,5'],
  ['Lainnya', 600000, '1,8'],
];

export const DASHBOARD_INSIGHTS = [
  ['Penting', 'down', 'Belanja bahan baku naik lebih cepat dari pendapatan', 'Bahan baku Rp18.600.000, naik 14,8% dari Rp16.200.000. Pendapatan naik 9,1%. Ini pembelian stok, belum tentu seluruhnya terpakai.', 'Cek harga pemasok ayam dan sisa stok sebelum belanja berikutnya.'],
  ['Perhatian', '', 'Food cost Ayam Bakar Madu 42%', 'Estimasi HPP Rp10.500 dari harga jual Rp25.000, berdasarkan resep tercatat.', 'Tinjau takaran atau harga jual.'],
];

export const MENU_SUMMARY_ROWS = [
  ['Ayam Bakar Madu', '612 porsi', 25000, 10500, 14500, 42],
  ['Nasi Goreng Kampung', '540 porsi', 22000, 6800, 15200, 31],
  ['Es Teh Manis', '1.180 gelas', 5000, 1100, 3900, 22],
  ['Soto Betawi', '298 porsi', 24000, null, null, null],
];

export const PAGES = [
  ['Dashboard', 'layout-dashboard'],
  ['Transaksi', 'arrow-left-right', 'Daftar, filter, pencarian, tambah/edit/hapus, detail, input dengan AI, dan scan struk.'],
  ['Manajemen Menu', 'utensils', 'Daftar dan detail menu, bahan baku, resep, serta harga bahan.'],
  ['Analisis Food Cost', 'pie-chart', 'HPP, food cost, margin, ranking menu, dan status data belum lengkap.'],
  ['Laporan Keuangan', 'file-text', 'Laba rugi, arus kas, pengeluaran, filter periode, dan unduh/cetak.'],
  ['AI Co-Pilot', 'sparkles', 'Chat, contoh pertanyaan, periode dan sumber data, feedback, serta seluruh state.'],
  ['Insight & Notifikasi', 'bell', 'Daftar insight, prioritas, detail, tandai dibaca, dan arsip.'],
  ['Pengaturan', 'settings', 'Akun, password, preferensi notifikasi, dan logout.'],
  ['Profil Bisnis', 'store', 'Nama, jenis usaha, alamat, kontak, mata uang, zona waktu, dan logo.'],
];

export function createInitialTransactions() {
  const tx = [
    ['Penjualan makan siang', 'Penjualan · QRIS · Manual', 620000, '26 Des', '', '2026-12-26T18:00'],
    ['Belanja ayam 15 kg', 'Bahan baku · Transfer · OCR', -650000, '26 Des', '', '2026-12-26T17:00'],
    ['Penjualan dine-in', 'Penjualan · Tunai · Manual', 485000, '26 Des', '', '2026-12-26T16:00'],
    ['Pesanan nasi kotak', 'Penjualan · Transfer · AI', 400000, '26 Des', '', '2026-12-26T15:00'],
    ['Isi ulang gas', 'Listrik, air, gas · Tunai · AI', -250000, '26 Des', '', '2026-12-26T14:00'],
    ['Penjualan minuman', 'Penjualan · QRIS · Manual', 375000, '26 Des', '', '2026-12-26T13:00'],
  ];

  const IN = [1500, 1450, 1500, 1550, 1800, 1900, 1550, 1600, 1550, 1650, 1700, 1900, 2000, 1700, 1700, 1750, 1800, 1850, 1980, 2150, 1620, 1600, 1720, 1950, 2250];
  const OUT = [3900, 1250, 700, 350, 1250, 650, 200, 900, 1800, 1850, 900, 1850, 800, 850, 1100, 1600, 900, 1200, 1600, 1300, 1900, 1100, 1050, 1450, 1400];
  const FIX = {
    1: ['Sewa tempat', 3500], 2: ['Gaji karyawan', 1000], 3: ['Kemasan', 350], 5: ['Gaji karyawan', 1000],
    6: ['Listrik, air, gas', 300], 8: ['Lainnya', 200], 9: ['Gaji karyawan', 1000], 10: ['Listrik, air, gas', 1200],
    11: ['Kemasan', 300], 12: ['Gaji karyawan', 1000], 13: ['Listrik, air, gas', 150], 15: ['Lainnya', 150],
    16: ['Gaji karyawan', 1000], 18: ['Kemasan', 300], 19: ['Gaji karyawan', 1000], 21: ['Lainnya', 250],
    22: ['Kemasan', 200], 23: ['Gaji karyawan', 1000],
  };

  for (let d = 25; d > 0; d--) {
    const add = (s, k, m, n, h) => n && tx.push([s, `${k} · ${m} · Manual`, n * 1000, `${d} Des`, '', `2026-12-${String(d).padStart(2, '0')}T${h}:00`]);
    const x = FIX[d];
    const a = Math.round(IN[d - 1] * 0.12) * 5;
    add('Penjualan dine-in', 'Penjualan', 'Tunai', a, '20');
    add('Penjualan QRIS', 'Penjualan', 'QRIS', IN[d - 1] - a, '19');
    if (x) add(`Pembayaran ${x[0].toLowerCase()}`, x[0], 'Transfer', -x[1], '11');
    add('Belanja bahan baku', 'Bahan baku', 'Tunai', -(OUT[d - 1] - (x ? x[1] : 0)), '08');
  }

  const FX = {
    1: ['Sewa tempat', 3500], 2: ['Gaji karyawan', 1000], 3: ['Kemasan', 500], 5: ['Gaji karyawan', 1000],
    9: ['Gaji karyawan', 1000], 10: ['Listrik, air, gas', 1800], 11: ['Kemasan', 500], 12: ['Gaji karyawan', 1000],
    15: ['Lainnya', 400], 16: ['Gaji karyawan', 1000], 19: ['Gaji karyawan', 1000], 23: ['Gaji karyawan', 1000],
  };
  for (const [a, b, inc, bb] of [[1, 7, 11000, 2000], [8, 14, 11400, 4000], [15, 21, 11600, 6300], [22, 26, 7800, 3900], [27, 30, 6400, 5000]]) {
    const n = b - a + 1;
    const split = (v, k) => (k < n - 1 ? Math.floor(v / n) : v - Math.floor(v / n) * (n - 1));
    for (let k = 0; k < n; k++) {
      const d = a + k;
      const add = (t, c, m, v) => tx.push([t, `${c} · ${m} · Manual`, v * 1000, `${d} Nov`, '', `2026-11-${String(d).padStart(2, '0')}T12:00`]);
      add('Penjualan harian', 'Penjualan', k % 2 ? 'QRIS' : 'Tunai', split(inc, k));
      add('Belanja bahan baku', 'Bahan baku', 'Tunai', -split(bb, k));
      if (FX[d]) add(`Pembayaran ${FX[d][0].toLowerCase()}`, FX[d][0], 'Transfer', -FX[d][1]);
    }
  }
  return tx;
}

export const menuArtSvg = (a, b, drink) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#e9eef4"/>${
      drink
        ? `<path d="M58 14h44l-7 66H65z" fill="#fff"/><path d="M61 30h38l-5 46H66z" fill="${a}"/><rect x="68" y="34" width="13" height="13" rx="3" fill="#fff8"/><path d="M84 40L104 4" stroke="${b}" stroke-width="4"/>`
        : `<circle cx="80" cy="45" r="40" fill="#fff"/><ellipse cx="72" cy="47" rx="27" ry="20" fill="${a}"/><ellipse cx="94" cy="38" rx="17" ry="12" fill="${b}"/><circle cx="96" cy="60" r="7" fill="#4f9d5d"/><circle cx="66" cy="42" r="3" fill="#dc4c4c"/>`
    }</svg>`
  );

export function createInitialMenuAndIngredients() {
  const ingredients = [
    ['Beras', 'Bahan pokok', 'kilogram', 150000, 10],
    ['Ayam', 'Protein', 'kilogram', 650000, 15],
    ['Telur', 'Protein', 'pcs', 60000, 30],
    ['Minyak goreng', 'Bahan pokok', 'liter', 36000, 2],
    ['Cabai', 'Bumbu', 'gram', 60000, 1000],
    ['Bawang merah', 'Bumbu', 'gram', 40000, 1000],
    ['Gula', 'Bahan pokok', 'gram', 40000, 2000],
    ['Kopi', 'Minuman', 'gram', 150000, 1000],
    ['Susu', 'Minuman', 'ml', 40000, 2000],
    ['Teh', 'Minuman', 'gram', 30000, 500],
    ['Gula aren', 'Minuman', 'ml', 30000, 1000],
    ['Mie basah', 'Bahan pokok', 'gram', null, null],
  ].map(([n, c, u, price, qty]) => ({ n, c, u, price, qty, date: price ? '2026-12-20' : '' }));

  const ing = (n) => ingredients.find((x) => x.n === n);
  const recipe = (arr) => arr.map(([n, q, u]) => [ing(n), q, u || ing(n).u]);

  const menus = [
    ['Nasi Goreng Spesial', 'Makanan', 22000, 'Nasi goreng dengan telur dan ayam suwir.', menuArtSvg('#c98a3c', '#f4d35e'), recipe([['Beras', 100, 'gram'], ['Telur', 1], ['Minyak goreng', 30, 'ml'], ['Bawang merah', 20], ['Cabai', 10], ['Ayam', 30, 'gram'], ['Gula', 3]])],
    ['Ayam Geprek', 'Makanan', 20000, 'Ayam goreng geprek dengan sambal.', menuArtSvg('#f1e6c8', '#c8622d'), recipe([['Ayam', 120, 'gram'], ['Beras', 100, 'gram'], ['Cabai', 25], ['Minyak goreng', 50, 'ml'], ['Bawang merah', 10]])],
    ['Mie Goreng', 'Makanan', 18000, 'Mie goreng telur.', menuArtSvg('#e0ac45', '#f4d35e'), recipe([['Mie basah', 150], ['Telur', 1], ['Cabai', 10]])],
    ['Es Teh Manis', 'Minuman', 5000, 'Teh manis dingin.', menuArtSvg('#b5651d', '#16b8c8', true), recipe([['Teh', 5], ['Gula', 40]])],
    ['Kopi Susu Gula Aren', 'Minuman', 18000, 'Kopi susu dengan gula aren.', menuArtSvg('#a9784f', '#243b53', true), recipe([['Kopi', 18], ['Susu', 120], ['Gula aren', 25]])],
    ['Nasi Ayam Bakar', 'Makanan', 25000, 'Ayam bakar madu dengan nasi.', menuArtSvg('#f1e6c8', '#8a4b2a'), recipe([['Ayam', 150, 'gram'], ['Beras', 120, 'gram'], ['Cabai', 20], ['Bawang merah', 15], ['Gula', 11], ['Minyak goreng', 10, 'ml']])],
  ].map(([n, c, p, d, img, r]) => ({ n, c, p, d, img, r, a: true, h: [] }));

  return { ingredients, menus };
}

export const SOLD_COUNTS = {
  'Nasi Goreng Spesial': [146, 621, 540, 572],
  'Ayam Geprek': [89, 380, 330, 350],
  'Mie Goreng': [32, 138, 120, 127],
  'Es Teh Manis': [319, 1357, 1180, 1251],
  'Kopi Susu Gula Aren': [54, 230, 200, 212],
  'Nasi Ayam Bakar': [165, 704, 612, 649],
};

export const INITIAL_INSIGHTS = [
  { id: 1, p: 'Penting', c: 'Food Cost', t: 'Food Cost Kopi Susu Gula Aren Meningkat', s: 'Persentase food cost menu ini naik dibandingkan periode sebelumnya.', per: 'Desember 2026', w: '26 Des, 08.00', rec: 'Periksa kembali harga bahan baku kopi dan susu serta komposisi resep.', x: 'Food cost naik dari 29,5% menjadi 32,5%. Angka ini masih di bawah batas 35%, tetapi arahnya perlu dipantau.', g: [['November', 29.5, '29,5%'], ['Desember', 32.5, '32,5%']], go: 3 },
  { id: 2, p: 'Penting', c: 'Pengeluaran', t: 'Belanja bahan baku naik lebih cepat dari pendapatan', s: 'Bahan baku naik 14,8%, sedangkan pendapatan naik 9,1%.', per: '1–26 Des vs 1–26 Nov', w: '26 Des, 08.00', rec: 'Cek harga pemasok ayam dan sisa stok sebelum belanja berikutnya.', x: 'Ini pembelian stok, belum tentu seluruhnya terpakai.', g: [['1–26 Nov', 16.2, 'Rp16.200.000'], ['1–26 Des', 18.6, 'Rp18.600.000']], go: 4 },
  { id: 3, p: 'Perhatian', c: 'Pengeluaran', t: 'Pengeluaran Operasional Meningkat', s: 'Beban operasional naik 2,4% dibandingkan periode sebelumnya.', per: '1–26 Des vs 1–26 Nov', w: '25 Des, 17.00', rec: 'Periksa pengeluaran operasional dan identifikasi kategori dengan kenaikan terbesar.', x: 'Di luar bahan baku dan kemasan.', g: [['1–26 Nov', 12.7, 'Rp12.700.000'], ['1–26 Des', 13, 'Rp13.000.000']], go: 4 },
  { id: 4, p: 'Perhatian', c: 'Pendapatan', t: 'Pendapatan Mengalami Penurunan', s: 'Pendapatan 26 Desember lebih rendah 16,4% dari hari sebelumnya.', per: '26 Des vs 25 Des 2026', w: '26 Des, 12.00', rec: 'Evaluasi tren penjualan dan identifikasi menu yang mengalami penurunan transaksi.', x: 'Hari ini mungkin belum selesai. Untuk sebulan, pendapatan masih naik.', g: [['25 Des', 2.25, 'Rp2.250.000'], ['26 Des', 1.88, 'Rp1.880.000']], go: 4 },
  { id: 5, p: 'Info', c: 'Profitabilitas Menu', t: 'Menu dengan Margin Tertinggi', s: 'Nasi Goreng Spesial punya estimasi margin tertinggi, Rp15.200 per porsi.', per: 'Desember 2026', w: '24 Des, 09.00', r: true, rec: 'Pertimbangkan untuk mempertahankan kualitas dan konsistensi menu tersebut.', x: 'Berdasarkan resep dan harga jual yang tercatat. Mie Goreng belum dapat dihitung.', g: [['Nasi Goreng Spesial', 15.2, 'Rp15.200'], ['Nasi Ayam Bakar', 14.5, 'Rp14.500'], ['Kopi Susu Gula Aren', 12.15, 'Rp12.150']], go: 3 },
  { id: 6, p: 'Info', c: 'Aktivitas Transaksi', t: 'Ada transaksi dari scan struk', s: 'Belanja ayam 15 kg senilai Rp650.000 dicatat melalui OCR.', per: '26 Desember 2026', w: '26 Des, 10.15', r: true, rec: 'Cocokkan dengan struk asli.', x: 'Hasil scan sebaiknya selalu diperiksa.', g: [], go: 1 },
];

export const INITIAL_NOTIFICATIONS = [
  { id: 1, type: 'Insight baru', t: 'Insight baru: food cost kopi susu', d: '26 Des, 08.00', ic: 'sparkles', open: 1 },
  { id: 2, type: 'Transaksi', t: 'Periksa transaksi hasil scan: Belanja ayam 15 kg', d: '26 Des, 10.15', ic: 'receipt', page: 1 },
  { id: 3, type: 'Keuangan', t: 'Ringkasan keuangan Desember berubah', d: '26 Des, 12.00', ic: 'wallet', page: 4 },
  { id: 4, type: 'Proses', t: 'Berhasil: data struk diproses (simulasi)', d: '26 Des, 10.14', ic: 'check-circle', r: true },
  { id: 5, type: 'Proses', t: 'Gagal: foto struk tidak terbaca (simulasi)', d: '25 Des, 19.40', ic: 'x-circle', page: 1 },
];
