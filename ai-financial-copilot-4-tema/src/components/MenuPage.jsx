import React from "react";

/* Extracted source reference from prototype:
// ===== Manajemen Menu (mock) =====
const U=["gram","kilogram","ml","liter","pcs"],CONV={"gram>kilogram":.001,"kilogram>gram":1000,"ml>liter":.001,"liter>ml":1000};
const I=[["Beras","Bahan pokok","kilogram",150000,10],["Ayam","Protein","kilogram",650000,15],["Telur","Protein","pcs",60000,30],["Minyak goreng","Bahan pokok","liter",36000,2],["Cabai","Bumbu","gram",60000,1000],["Bawang merah","Bumbu","gram",40000,1000],["Gula","Bahan pokok","gram",40000,2000],["Kopi","Minuman","gram",150000,1000],["Susu","Minuman","ml",40000,2000],["Teh","Minuman","gram",30000,500],["Gula aren","Minuman","ml",30000,1000],["Mie basah","Bahan pokok","gram",null,null]].map(([n,c,u,price,qty])=>({n,c,u,price,qty,date:price?"2026-12-20":""}));
const art=(a,b,drink)=>"data:image/svg+xml,"+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#e9eef4"/>${drink?`<path d="M58 14h44l-7 66H65z" fill="#fff"/><path d="M61 30h38l-5 46H66z" fill="${a}"/><rect x="68" y="34" width="13" height="13" rx="3" fill="#fff8"/><path d="M84 40L104 4" stroke="${b}" stroke-width="4"/>`:`<circle cx="80" cy="45" r="40" fill="#fff"/><ellipse cx="72" cy="47" rx="27" ry=
*/
export default function MenuPage() {
  return <section className="page-slot" data-page="menu" />;
}
