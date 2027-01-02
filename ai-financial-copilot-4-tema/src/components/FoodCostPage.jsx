import React from "react";

/* Extracted source reference from prototype:
// ===== Analisis Food Cost: memakai M dan I dari Manajemen Menu =====
const PER=["7 hari terakhir","30 hari terakhir","Bulan ini","Bulan sebelumnya"];
const SOLD={"Nasi Goreng Spesial":[146,621,540,572],"Ayam Geprek":[89,380,330,350],"Mie Goreng":[32,138,120,127],"Es Teh Manis":[319,1357,1180,1251],"Kopi Susu Gula Aren":[54,230,200,212],"Nasi Ayam Bakar":[165,704,612,649]};
const K={p:"Bulan ini",c:"",q:"",st:"",s:"fc",d:-1,lo:35,hi:45};
const stat=f=>f==null?"Belum dapat dihitung":f<=K.lo?"Terkendali":f<=K.hi?"Perlu Diperhatikan":"Tinggi";
const tone={"Terkendali":["#16A36A","✓"],"Perlu Diperhatikan":["#E5A000","◆"],"Tinggi":["#DC4C4C","▲"],"Belum dapat dihitung":["#98a2b3","—"]};
const badge=t=>`<span class="st" style="border-color:${tone[t][0]}">${tone[t][1]} ${t}</span>`,pct=f=>f==null?"—":f.toLocaleString("id-ID",{maximumFractionDigits:1})+"%";
const calc=m=>{const h=hpp(m),f=h==null?null:h/m.p*100;return{m,i:M.indexOf(m),n:m.n,c:m.c,p:m.p,h,f,g:h==null?null:m.p-h,st:stat(f),sold:(SOLD[m.n]||[0,0,0,0])[PER.indexOf(K.p)]}};
const toMenu=t=>`<button onclick="dr.close();mt='${t}';go(2)">${t=="Resep"?"Lengkapi di Manajemen Menu":"Buka Manajemen Menu"}</button>`;
const term=`<deta
*/
export default function FoodCostPage() {
  return <section className="page-slot" data-page="foodcost" />;
}
