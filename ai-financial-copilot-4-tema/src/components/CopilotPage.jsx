import React from "react";

/* Extracted source reference from prototype:
// ===== AI Co-Pilot (simulasi, tanpa AI sungguhan) =====
const CQ={"Analisis Keuangan":["Analisis kondisi keuangan bulan ini","Mengapa keuntungan bisnis saya menurun?","Bagaimana tren pendapatan bisnis saya?"],"Analisis Pengeluaran":["Apa pengeluaran terbesar bisnis saya?","Bagaimana cara mengurangi biaya operasional?","Kategori pengeluaran apa yang perlu diperhatikan?"],"Analisis Menu":["Menu apa yang paling menguntungkan?","Menu mana yang memiliki food cost tinggi?","Apakah harga jual menu saya sudah sesuai?"],"Strategi Bisnis":["Berikan rekomendasi untuk meningkatkan keuntungan","Apa yang harus saya prioritaskan bulan ini?","Bantu saya menentukan target penjualan"]},QL=Object.values(CQ).flat();
function facts(){const r=between("2026-12-01","2026-12-26"),o={rows:r},A=agg(r),B=agg(between("2026-11-01","2026-11-26")),c=cats(o),p=cats({rows:between("2026-11-01","2026-11-26")}),all=M.map(calc),ok=all.filter(x=>x.h!=null);return{r,A,B,c,p:Object.fromEntries(p),ok,no:all.filter(x=>x.h==null)}}
const up=(v,p)=>{const d=chg(v,p);return d==null?"":`${d>=0?"naik":"turun"} ${pct(Math.abs(d))}`};
function answer(q){const k=QL.findIndex(x=>x.toLowerCase()==q.toLowerCase().replace(/\.$/,""))+
*/
export default function CopilotPage() {
  return <section className="page-slot" data-page="copilot" />;
}
