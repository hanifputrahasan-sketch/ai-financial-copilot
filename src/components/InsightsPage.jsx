import React from "react";

/* Extracted source reference from prototype:
// ===== Insight & Notifikasi: data mock terpisah, angka sudah jadi (tanpa perhitungan) =====
const CATI={"Pendapatan":"trending-down","Pengeluaran":"wallet","Food Cost":"pie-chart","Profitabilitas Menu":"utensils","Aktivitas Transaksi":"arrow-left-right"};
const INSG=[
{id:1,p:"Penting",c:"Food Cost",t:"Food Cost Kopi Susu Gula Aren Meningkat",s:"Persentase food cost menu ini naik dibandingkan periode sebelumnya.",per:"Desember 2026",w:"26 Des, 08.00",rec:"Periksa kembali harga bahan baku kopi dan susu serta komposisi resep.",x:"Food cost naik dari 29,5% menjadi 32,5%. Angka ini masih di bawah batas 35%, tetapi arahnya perlu dipantau.",g:[["November",29.5,"29,5%"],["Desember",32.5,"32,5%"]],go:3},
{id:2,p:"Penting",c:"Pengeluaran",t:"Belanja bahan baku naik lebih cepat dari pendapatan",s:"Bahan baku naik 14,8%, sedangkan pendapatan naik 9,1%.",per:"1–26 Des vs 1–26 Nov",w:"26 Des, 08.00",rec:"Cek harga pemasok ayam dan sisa stok sebelum belanja berikutnya.",x:"Ini pembelian stok, belum tentu seluruhnya terpakai.",g:[["1–26 Nov",16.2,"Rp16.200.000"],["1–26 Des",18.6,"Rp18.600.000"]],go:4},
{id:3,p:"Perhatian",c:"Pengeluaran",t:"Pengeluaran Operasional Meningkat",s:"Beban operasiona
*/
export default function InsightsPage() {
  return <section className="page-slot" data-page="insights" />;
}
