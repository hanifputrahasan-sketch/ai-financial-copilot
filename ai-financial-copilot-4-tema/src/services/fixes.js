// Perbaikan yang ditempel setelah logika prototipe (berbagi scope global).
export const FIXES_JS = `
(()=>{
const KEY="umkm-tx-v1";
const net=()=>tx.reduce((a,t)=>a+t[2],0),seed=net();
try{const s=JSON.parse(localStorage.getItem(KEY));if(Array.isArray(s)&&s.every(t=>Array.isArray(t)&&typeof t[5]=="string"&&Number.isFinite(t[2])))tx.splice(0,tx.length,...s)}catch(e){}
F0.to="";F.to="";
const sum=(a,b,s)=>tx.reduce((n,t)=>{const d=t[5].slice(0,10);return d>=a&&d<=b&&t[2]*s>0?n+Math.abs(t[2]):n},0);
const day=n=>"2026-12-"+String(n).padStart(2,"0");
const pct=(v,p)=>p?Math.round((v-p)/Math.abs(p)*1000)/10:0;
const R={"Hari Ini":[day(26),day(26),day(25),day(25),[]],"7 Hari":[day(20),day(26),day(13),day(19),[20,21,22,23,24,25,26].map(n=>[n,n])],"Bulan Ini":[day(1),day(26),"2026-11-01","2026-11-26",[[1,7],[8,14],[15,21],[22,26]]],"Bulan Lalu":["2026-11-01","2026-11-30",null,null,null]};
function recalc(){
for(const [k,[a,b,c,d,bk]] of Object.entries(R)){
const o=P[k],i=sum(a,b,1),e=sum(a,b,-1),saldo=k=="Bulan Lalu"?o.v[3]:18420000+net()-seed;
o.v=[i,e,i-e,saldo];
if(c){const pi=sum(c,d,1),pe=sum(c,d,-1);X[k].q.splice(0,3,pi,pe,pi-pe);o.c=o.v.map((v,j)=>pct(v,X[k].q[j]))}
if(bk&&bk.length){o.i=bk.map(([x,y])=>sum(day(x),day(y),1)/1000);o.e=bk.map(([x,y])=>sum(day(x),day(y),-1)/1000);X[k].p=o.i.map((v,j)=>v-o.e[j])}
}
const total=sum(day(1),day(26),-1);
cat.forEach(c=>{c[1]=tx.reduce((n,t)=>t[2]<0&&t[5]>=day(1)&&t[5].slice(0,10)<=day(26)&&meta(t)[0]==c[0]?n-t[2]:n,0);c[2]=(total?c[1]/total*100:0).toFixed(1).replace(".",",")});
}
const base=render;
render=function(){recalc();base();try{localStorage.setItem(KEY,JSON.stringify(tx))}catch(e){}};
render();
})();
`;
