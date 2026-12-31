// Menerjemahkan model data <-> bentuk yang dipakai prototype (array posisi dan objek berkunci pendek).
// Prototype hanya memegang PROYEKSI; setiap perubahan dikirim kembali ke store berdasarkan ID.
import { formatDate } from "../domain/transaction.js";
import { getToday } from "../domain/period.js";
import { rp } from "../domain/money.js";
import { defaultMenuArt } from "../data/seed/menuArt.js";
import { createSeed } from "../data/seed/initialData.js";
import { selectActiveIngredients, selectActiveMenus, selectBusiness, selectTransactions } from "../store/selectors.js";

const shortDate = (date) => new Date(date.slice(0, 10)).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });

function toRow(t) {
  const row = [
    t.description,
    `${t.category} · ${t.method} · ${t.source}`,
    t.type === "income" ? t.amount : -t.amount,
    shortDate(t.date),
    t.note,
    t.date,
  ];
  row.id = t.id;
  return row;
}

function fromRow([description, info, signed, , note, date]) {
  const [category, method, source] = info.split(" · ");
  return { description, category, method, source, type: signed > 0 ? "income" : "expense", amount: Math.abs(signed), note: note ?? "", date };
}

const toIngredient = (g) => ({
  id: g.id,
  n: g.name,
  c: g.category,
  u: g.unit,
  price: g.lastPurchase.price,
  qty: g.lastPurchase.qty,
  date: g.lastPurchase.date,
  ...(g.deleted && { del: true }),
});

const toMenu = (m, ingredients) => ({
  id: m.id,
  n: m.name,
  c: m.category,
  p: m.price,
  d: m.description,
  img: m.image,
  r: m.recipe.map((l) => [ingredients.get(l.ingredientId), l.qty, l.unit]),
  a: m.active,
  h: m.priceHistory.map((h) => `${formatDate(h.date)}: ${rp(h.from)} menjadi ${rp(h.to)}`),
  sold: m.demoSold,
});

const toProfile = (b) => ({
  name: b.name, type: b.type, other: b.otherType, addr: b.address, phone: b.phone, logo: b.logo, cur: b.currency, tz: b.timezone,
});

/** `now` memberi waktu perangkat; bisa dibekukan untuk pengujian. */
export function createLegacyData(store, { now = () => new Date() } = {}) {
  const seedMenuIds = new Set(createSeed().menus.map((m) => m.id));
  const save = (id, add, update) => (id ? update(id) : add());

  return {
    read() {
      const state = store.getSnapshot();
      // Termasuk bahan terhapus: resep lama masih merujuknya. Objeknya dipakai bersama I dan M.
      const ingredients = new Map(state.ingredients.map((g) => [g.id, toIngredient(g)]));
      const menus = selectActiveMenus(state);
      return {
        tx: selectTransactions(state).map(toRow),
        I: selectActiveIngredients(state).map((g) => ingredients.get(g.id)),
        M: menus.map((m) => toMenu(m, ingredients)),
        // Daftar menu Dashboard masih mock; hanya menu buatan pengguna yang ditambahkan.
        extraMenus: menus
          .filter((m) => !seedMenuIds.has(m.id))
          .map((m) => [m.name, "0 porsi", m.price, null, null, null, "Resep belum diisi", m.active ? "Aktif" : "Nonaktif"]),
      };
    },

    /** Cap rekaman saat form dibuka, untuk mendeteksi perubahan dari tempat lain sebelum menyimpan. */
    stamp(collection, id) {
      const state = store.getSnapshot();
      const record = collection === "business" ? state.business : state[collection].find((r) => r.id === id);
      return record ? JSON.stringify(record) : null;
    },

    saveTransaction: (id, row, expected) =>
      save(id, () => store.addTransaction(fromRow(row)), () => store.updateTransaction(id, fromRow(row), { expected })),
    deleteTransaction: (id) => store.removeTransaction(id),

    saveMenu(id, { n, c, d, p, a, img }, expected) {
      const data = { name: n, category: c, description: d, price: p, active: a, image: img || defaultMenuArt(c) };
      return save(id, () => store.addMenu(data), () => store.updateMenu(id, data, { changedOn: getToday(now), expected }));
    },
    deleteMenu: (id) => store.removeMenu(id),
    saveRecipe: (menuId, lines, expected) =>
      store.updateMenu(menuId, { recipe: lines.map(([g, q, u]) => ({ ingredientId: g.id, qty: Number(q), unit: u })) }, { expected }),

    saveIngredient(id, { n, c, u, price, qty, date }, expected) {
      const data = { name: n, category: c, unit: u, lastPurchase: { price, qty, date } };
      return save(id, () => store.addIngredient(data), () => store.updateIngredient(id, data, { expected }));
    },
    deleteIngredient: (id) => store.removeIngredient(id),

    loadBusiness: () => toProfile(selectBusiness(store.getSnapshot())),
    demoBusiness: () => toProfile(createSeed().business),
    saveBusiness: ({ name, type, other, addr, phone, logo, cur, tz }, expected) =>
      store.updateBusiness({ name, type, otherType: other, address: addr, phone, logo, currency: cur, timezone: tz }, { expected }),

    loadChats: () => store.loadChats(),
    saveChats: (chats) => store.saveChats(chats),

    /** Dipanggil saat data berubah dari luar halaman ini (tab lain atau reset). */
    onExternalChange: (callback) => store.subscribe(({ external }) => external && callback()),
  };
}
