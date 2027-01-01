// Data demo awal. Nilainya sama persis dengan yang sebelumnya dibuat di dalam prototype;
// dipakai hanya ketika belum ada data tersimpan.
import { menuArt } from "./menuArt.js";
import { SCHEMA_VERSION } from "../migrations/index.js";

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const pad = (n) => String(n).padStart(2, "0");

const DECEMBER_TODAY = [["Penjualan makan siang","Penjualan · QRIS · Manual",620000],["Belanja ayam 15 kg","Bahan baku · Transfer · OCR",-650000],["Penjualan dine-in","Penjualan · Tunai · Manual",485000],["Pesanan nasi kotak","Penjualan · Transfer · AI",400000],["Isi ulang gas","Listrik, air, gas · Tunai · AI",-250000],["Penjualan minuman","Penjualan · QRIS · Manual",375000]];

const IN=[1500,1450,1500,1550,1800,1900,1550,1600,1550,1650,1700,1900,2000,1700,1700,1750,1800,1850,1980,2150,1620,1600,1720,1950,2250];
const OUT=[3900,1250,700,350,1250,650,200,900,1800,1850,900,1850,800,850,1100,1600,900,1200,1600,1300,1900,1100,1050,1450,1400];
const FIX={1:["Sewa tempat",3500],2:["Gaji karyawan",1000],3:["Kemasan",350],5:["Gaji karyawan",1000],6:["Listrik, air, gas",300],8:["Lainnya",200],9:["Gaji karyawan",1000],10:["Listrik, air, gas",1200],11:["Kemasan",300],12:["Gaji karyawan",1000],13:["Listrik, air, gas",150],15:["Lainnya",150],16:["Gaji karyawan",1000],18:["Kemasan",300],19:["Gaji karyawan",1000],21:["Lainnya",250],22:["Kemasan",200],23:["Gaji karyawan",1000]};

const FX={1:["Sewa tempat",3500],2:["Gaji karyawan",1000],3:["Kemasan",500],5:["Gaji karyawan",1000],9:["Gaji karyawan",1000],10:["Listrik, air, gas",1800],11:["Kemasan",500],12:["Gaji karyawan",1000],15:["Lainnya",400],16:["Gaji karyawan",1000],19:["Gaji karyawan",1000],23:["Gaji karyawan",1000]};
const NOVEMBER_WEEKS = [[1,7,11000,2000],[8,14,11400,4000],[15,21,11600,6300],[22,26,7800,3900],[27,30,6400,5000]]; // [dariHari, sampaiHari, pemasukan, belanjaBahan] dalam ribuan

const INGREDIENTS = [["Beras","Bahan pokok","kilogram",150000,10],["Ayam","Protein","kilogram",650000,15],["Telur","Protein","pcs",60000,30],["Minyak goreng","Bahan pokok","liter",36000,2],["Cabai","Bumbu","gram",60000,1000],["Bawang merah","Bumbu","gram",40000,1000],["Gula","Bahan pokok","gram",40000,2000],["Kopi","Minuman","gram",150000,1000],["Susu","Minuman","ml",40000,2000],["Teh","Minuman","gram",30000,500],["Gula aren","Minuman","ml",30000,1000],["Mie basah","Bahan pokok","gram",null,null]];

const MENUS = [["Nasi Goreng Spesial","Makanan",22000,"Nasi goreng dengan telur dan ayam suwir.",menuArt("#c98a3c","#f4d35e"),[["Beras",100,"gram"],["Telur",1],["Minyak goreng",30,"ml"],["Bawang merah",20],["Cabai",10],["Ayam",30,"gram"],["Gula",3]]],["Ayam Geprek","Makanan",20000,"Ayam goreng geprek dengan sambal.",menuArt("#f1e6c8","#c8622d"),[["Ayam",120,"gram"],["Beras",100,"gram"],["Cabai",25],["Minyak goreng",50,"ml"],["Bawang merah",10]]],["Mie Goreng","Makanan",18000,"Mie goreng telur.",menuArt("#e0ac45","#f4d35e"),[["Mie basah",150],["Telur",1],["Cabai",10]]],["Es Teh Manis","Minuman",5000,"Teh manis dingin.",menuArt("#b5651d","#16b8c8",1),[["Teh",5],["Gula",40]]],["Kopi Susu Gula Aren","Minuman",18000,"Kopi susu dengan gula aren.",menuArt("#a9784f","#243b53",1),[["Kopi",18],["Susu",120],["Gula aren",25]]],["Nasi Ayam Bakar","Makanan",25000,"Ayam bakar madu dengan nasi.",menuArt("#f1e6c8","#8a4b2a"),[["Ayam",150,"gram"],["Beras",120,"gram"],["Cabai",20],["Bawang merah",15],["Gula",11],["Minyak goreng",10,"ml"]]]];

/** Porsi terjual demo: [7 hari, 30 hari, bulan ini, bulan lalu]. */
const DEMO_SOLD = {"Nasi Goreng Spesial":[146,621,540,572],"Ayam Geprek":[89,380,330,350],"Mie Goreng":[32,138,120,127],"Es Teh Manis":[319,1357,1180,1251],"Kopi Susu Gula Aren":[54,230,200,212],"Nasi Ayam Bakar":[165,704,612,649]};

const BUSINESS = {name:"Kedai Rasa Nusantara",type:"Warung Makan",other:"",addr:"Jl. Contoh Rasa No. 12 (alamat demo)",phone:"0812-0000-0000",logo:"",cur:"Rupiah Indonesia (IDR)",tz:"Asia/Jakarta (WIB)"};

function transactions() {
  const rows = DECEMBER_TODAY.map(([description, info, amount], i) => [description, info, amount, `2026-12-26T${18 - i}:00`]);

  for (let d = 25; d > 0; d--) {
    const add = (description, category, method, thousands, hour) =>
      thousands && rows.push([description, `${category} · ${method} · Manual`, thousands * 1000, `2026-12-${pad(d)}T${hour}:00`]);
    const fixed = FIX[d];
    const cash = Math.round(IN[d - 1] * 0.12) * 5;
    add("Penjualan dine-in", "Penjualan", "Tunai", cash, 20);
    add("Penjualan QRIS", "Penjualan", "QRIS", IN[d - 1] - cash, 19);
    if (fixed) add("Pembayaran " + fixed[0].toLowerCase(), fixed[0], "Transfer", -fixed[1], 11);
    add("Belanja bahan baku", "Bahan baku", "Tunai", -(OUT[d - 1] - (fixed ? fixed[1] : 0)), "08");
  }

  for (const [from, to, income, ingredients] of NOVEMBER_WEEKS) {
    const n = to - from + 1;
    const split = (value, k) => (k < n - 1 ? Math.floor(value / n) : value - Math.floor(value / n) * (n - 1));
    for (let k = 0; k < n; k++) {
      const d = from + k;
      const add = (description, category, method, thousands) =>
        rows.push([description, `${category} · ${method} · Manual`, thousands * 1000, `2026-11-${pad(d)}T12:00`]);
      add("Penjualan harian", "Penjualan", k % 2 ? "QRIS" : "Tunai", split(income, k));
      add("Belanja bahan baku", "Bahan baku", "Tunai", -split(ingredients, k));
      if (FX[d]) add("Pembayaran " + FX[d][0].toLowerCase(), FX[d][0], "Transfer", -FX[d][1]);
    }
  }

  return rows.map(([description, info, signed, date], i) => {
    const [category, method, source] = info.split(" · ");
    return {
      id: `trx-seed-${String(i + 1).padStart(3, "0")}`,
      date,
      type: signed > 0 ? "income" : "expense",
      category,
      method,
      source,
      amount: Math.abs(signed),
      description,
      note: "",
      items: [],
    };
  });
}

export function createSeed() {
  const ingredients = INGREDIENTS.map(([name, category, unit, price, qty]) => ({
    id: "ing-" + slug(name),
    name,
    category,
    unit,
    lastPurchase: { price, qty, date: price ? "2026-12-20" : "" },
  }));
  const byName = new Map(ingredients.map((g) => [g.name, g]));

  const menus = MENUS.map(([name, category, price, description, image, recipe]) => ({
    id: "mnu-" + slug(name),
    name,
    category,
    price,
    description,
    image,
    active: true,
    recipe: recipe.map(([ingredient, qty, unit]) => ({
      ingredientId: byName.get(ingredient).id,
      qty,
      unit: unit || byName.get(ingredient).unit,
    })),
    priceHistory: [],
    demoSold: DEMO_SOLD[name],
  }));

  return {
    schemaVersion: SCHEMA_VERSION,
    transactions: transactions(),
    ingredients,
    menus,
    business: {
      id: "business",
      name: BUSINESS.name,
      type: BUSINESS.type,
      otherType: BUSINESS.other,
      address: BUSINESS.addr,
      phone: BUSINESS.phone,
      logo: BUSINESS.logo,
      currency: BUSINESS.cur,
      timezone: BUSINESS.tz,
    },
  };
}
