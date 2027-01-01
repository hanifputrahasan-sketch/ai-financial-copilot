import React, { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import {
  compatibleUnitsFor,
  formatPercentString,
  formatRupiahString,
  masterDataApi,
  normalizeDecimalString,
  parseRupiahInput,
} from "../../api/index.js";
import "../auth/auth.css";

const EMPTY_MENU_FORM = {
  name: "",
  price_offline: "",
  price_online: "",
  online_commission_pct: "20",
  target_margin_pct: "50",
};

function foodCostBadge(status) {
  if (status === "TERKENDALI") return { cls: "ok", label: "Terkendali" };
  if (status === "PERLU_DIPERHATIKAN") return { cls: "warn", label: "Perlu Diperhatikan" };
  if (status === "TINGGI") return { cls: "err", label: "Tinggi" };
  return { cls: "", label: "Belum dihitung" };
}

function MenuLive() {
  const { toggleMenu } = useAppActions();
  const [menus, setMenus] = useState([]);
  const [ingredients, setIngredients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const [editingMenuId, setEditingMenuId] = useState(null);
  const [menuForm, setMenuForm] = useState(EMPTY_MENU_FORM);

  const [recipeMenuDetail, setRecipeMenuDetail] = useState(null);
  const [recipeLines, setRecipeLines] = useState([]);
  const [recipeLoading, setRecipeLoading] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [menuList, ingList] = await Promise.all([
        masterDataApi.listMenus(),
        masterDataApi.listIngredients(),
      ]);
      setMenus(Array.isArray(menuList) ? menuList : []);
      setIngredients(Array.isArray(ingList) ? ingList : []);
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat data menu & bahan baku." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const resetMenuForm = () => {
    setEditingMenuId(null);
    setMenuForm(EMPTY_MENU_FORM);
  };

  const openEditMenu = async (summary) => {
    setMsg(null);
    setBusy(true);
    try {
      const detail = await masterDataApi.getMenu(summary.menu_item_id);
      setEditingMenuId(detail.menu.id);
      setMenuForm({
        name: detail.menu.name || "",
        price_offline: String(detail.menu.price_offline ?? ""),
        price_online: String(detail.menu.price_online ?? ""),
        online_commission_pct: String(detail.menu.online_commission_pct ?? "0"),
        target_margin_pct: String(detail.menu.target_margin_pct ?? "0"),
      });
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat detail menu." });
    } finally {
      setBusy(false);
    }
  };

  const openRecipeEditor = async (summary) => {
    setMsg(null);
    setRecipeLoading(true);
    try {
      const detail = await masterDataApi.getMenu(summary.menu_item_id);
      setRecipeMenuDetail(detail);
      setRecipeLines(
        (detail.recipe || []).map((row) => ({
          ingredient_id: row.ingredient_id,
          qty_required: String(row.qty_required ?? ""),
          recipe_unit: row.recipe_unit || row.ingredient_base_unit,
          is_deleted: row.is_deleted,
          deleted_name: row.ingredient_name,
        }))
      );
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat resep menu." });
    } finally {
      setRecipeLoading(false);
    }
  };

  const handleMenuSubmit = async (e) => {
    e.preventDefault();
    setMsg(null);

    const name = menuForm.name.trim();
    const priceOffline = parseRupiahInput(menuForm.price_offline);
    const priceOnline = parseRupiahInput(menuForm.price_online);
    const comm = normalizeDecimalString(menuForm.online_commission_pct || "0");
    const targetMargin = normalizeDecimalString(menuForm.target_margin_pct || "0");

    if (!name) {
      setMsg({ type: "err", text: "Nama menu wajib diisi." });
      return;
    }
    if (priceOffline === null || priceOffline.startsWith("-") || priceOnline === null || priceOnline.startsWith("-")) {
      setMsg({ type: "err", text: "Harga offline & online harus berupa nominal Rupiah valid." });
      return;
    }
    if (comm === null || targetMargin === null) {
      setMsg({ type: "err", text: "Komisi online dan target margin harus berupa angka desimal valid." });
      return;
    }

    const payload = {
      name,
      price_offline: priceOffline,
      price_online: priceOnline,
      online_commission_pct: comm,
      target_margin_pct: targetMargin,
    };

    setBusy(true);
    try {
      if (editingMenuId) {
        await masterDataApi.updateMenu(editingMenuId, payload);
        setMsg({ type: "ok", text: `Menu "${name}" diperbarui.` });
      } else {
        await masterDataApi.createMenu(payload);
        setMsg({ type: "ok", text: `Menu "${name}" ditambahkan.` });
      }
      resetMenuForm();
      await loadAll();
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal menyimpan menu." });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMenu = async (summary) => {
    if (!window.confirm(`Hapus menu "${summary.name}"?`)) return;
    setMsg(null);
    setBusy(true);
    try {
      await masterDataApi.deleteMenu(summary.menu_item_id);
      if (editingMenuId === summary.menu_item_id) resetMenuForm();
      if (recipeMenuDetail?.menu?.id === summary.menu_item_id) {
        setRecipeMenuDetail(null);
        setRecipeLines([]);
      }
      setMsg({ type: "ok", text: `Menu "${summary.name}" dihapus.` });
      await loadAll();
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal menghapus menu." });
    } finally {
      setBusy(false);
    }
  };

  const addRecipeLine = () => {
    const firstAvailable = ingredients.find(
      (g) => !recipeLines.some((line) => line.ingredient_id === g.id)
    );
    if (!firstAvailable) {
      setMsg({ type: "err", text: "Semua bahan baku aktif sudah ada di resep ini (atau belum ada bahan baku)." });
      return;
    }
    setRecipeLines((lines) => [
      ...lines,
      {
        ingredient_id: firstAvailable.id,
        qty_required: "",
        recipe_unit: firstAvailable.base_unit,
        is_deleted: false,
      },
    ]);
  };

  const updateRecipeLine = (idx, patch) => {
    setRecipeLines((lines) =>
      lines.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.ingredient_id) {
          const ing = ingredients.find((g) => g.id === patch.ingredient_id);
          if (ing) {
            next.recipe_unit = ing.base_unit;
            next.is_deleted = false;
          }
        }
        return next;
      })
    );
  };

  const handleSaveRecipe = async (e) => {
    e.preventDefault();
    if (!recipeMenuDetail?.menu?.id) return;
    setMsg(null);

    const activeLines = recipeLines.map((l) => ({
      ingredient_id: l.ingredient_id,
      qty_required: l.qty_required,
      recipe_unit: l.recipe_unit,
    }));

    setBusy(true);
    try {
      const updated = await masterDataApi.replaceRecipe(recipeMenuDetail.menu.id, activeLines);
      setRecipeMenuDetail(updated);
      setRecipeLines(
        (updated.recipe || []).map((row) => ({
          ingredient_id: row.ingredient_id,
          qty_required: String(row.qty_required ?? ""),
          recipe_unit: row.recipe_unit,
          is_deleted: row.is_deleted,
          deleted_name: row.ingredient_name,
        }))
      );
      setMsg({ type: "ok", text: `Resep menu "${updated.menu.name}" berhasil disimpan.` });
      await loadAll();
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal menyimpan resep menu." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Manajemen Menu & Resep">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Manajemen Menu &amp; Resep</h1>
          <small>
            Semua angka <b>HPP Menu</b> (<code>hpp_menu</code>), food cost %, dan margin dihitung deterministik oleh server.
          </small>
        </div>
        <button type="button" onClick={loadAll} disabled={loading || busy}>
          <Icon name="refresh-cw" />
          Muat Ulang
        </button>
      </div>

      {msg && (
        <div className={`rp-alert ${msg.type}`} role="status">
          {msg.text}
        </div>
      )}

      <div className="rp-card">
        <h2>{editingMenuId ? "Edit Menu" : "Tambah Menu Baru"}</h2>
        <p className="rp-desc">Atur harga offline/online, komisi ojol, dan target margin sebagai string desimal.</p>
        <form onSubmit={handleMenuSubmit} className="rp-form-stack">
          <div className="rp-grid">
            <label className="rp-field">
              Nama Menu *
              <input
                type="text"
                placeholder="Contoh: Ayam Geprek Spesial"
                value={menuForm.name}
                onChange={(e) => setMenuForm((f) => ({ ...f, name: e.target.value }))}
                disabled={busy}
                required
              />
            </label>
            <label className="rp-field">
              Harga Offline (Rp) *
              <input
                type="text"
                inputMode="decimal"
                placeholder="25000"
                value={menuForm.price_offline}
                onChange={(e) => setMenuForm((f) => ({ ...f, price_offline: e.target.value }))}
                disabled={busy}
                required
              />
            </label>
            <label className="rp-field">
              Harga Online (Rp) *
              <input
                type="text"
                inputMode="decimal"
                placeholder="32000"
                value={menuForm.price_online}
                onChange={(e) => setMenuForm((f) => ({ ...f, price_online: e.target.value }))}
                disabled={busy}
                required
              />
            </label>
            <label className="rp-field">
              Komisi Online (%)
              <input
                type="text"
                inputMode="decimal"
                placeholder="20"
                value={menuForm.online_commission_pct}
                onChange={(e) => setMenuForm((f) => ({ ...f, online_commission_pct: e.target.value }))}
                disabled={busy}
              />
            </label>
            <label className="rp-field">
              Target Margin (%)
              <input
                type="text"
                inputMode="decimal"
                placeholder="50"
                value={menuForm.target_margin_pct}
                onChange={(e) => setMenuForm((f) => ({ ...f, target_margin_pct: e.target.value }))}
                disabled={busy}
              />
            </label>
          </div>
          <div className="rp-actions">
            {editingMenuId && (
              <button type="button" onClick={resetMenuForm} disabled={busy}>
                Batal Edit
              </button>
            )}
            <button type="submit" className="pri" disabled={busy}>
              {busy ? "Menyimpan…" : editingMenuId ? "Simpan Perubahan" : "Tambah Menu"}
            </button>
          </div>
        </form>
      </div>

      <div className="rp-card">
        <h2>Daftar Menu ({menus.length})</h2>
        <p className="rp-desc">
          Sumber data: <code>GET /api/menus</code>. Nilai <b>HPP Menu</b> berbeda dari <b>HPP Kas</b> di laporan laba rugi.
        </p>

        {loading ? (
          <p className="rp-empty">Memuat menu…</p>
        ) : menus.length === 0 ? (
          <p className="rp-empty">Belum ada menu. Tambahkan menu pertama di atas.</p>
        ) : (
          <div className="rp-table-wrap">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>Menu</th>
                  <th className="num">HPP Menu</th>
                  <th className="num">Harga Offline</th>
                  <th className="num">Harga Online</th>
                  <th className="num">Food Cost (Off)</th>
                  <th>Status</th>
                  <th className="num">Margin Off</th>
                  <th className="num">Margin On</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {menus.map((m) => {
                  const badge = foodCostBadge(m.food_cost_offline_status);
                  const incomplete = m.hpp_menu === null || m.hpp_menu === undefined;
                  return (
                    <tr key={m.menu_item_id}>
                      <td>
                        <b>{m.name}</b>
                        {incomplete && (
                          <small style={{ display: "block", color: "#8a5f00" }}>
                            Resep belum lengkap
                          </small>
                        )}
                      </td>
                      <td className="num">
                        {incomplete ? "—" : <b>{formatRupiahString(m.hpp_menu)}</b>}
                      </td>
                      <td className="num">{formatRupiahString(m.price_offline)}</td>
                      <td className="num">{formatRupiahString(m.price_online)}</td>
                      <td className="num">{formatPercentString(m.food_cost_offline_pct)}</td>
                      <td>
                        <span className={`rp-badge ${badge.cls}`}>{badge.label}</span>
                      </td>
                      <td className="num">{formatPercentString(m.margin_offline_pct)}</td>
                      <td className="num">{formatPercentString(m.margin_online_pct)}</td>
                      <td>
                        <div className="rp-row-actions">
                          <button type="button" onClick={() => openRecipeEditor(m)} disabled={busy}>
                            Resep
                          </button>
                          <button type="button" onClick={() => openEditMenu(m)} disabled={busy}>
                            Edit
                          </button>
                          <button
                            type="button"
                            className="rp-btn-danger"
                            onClick={() => handleDeleteMenu(m)}
                            disabled={busy}
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(recipeLoading || recipeMenuDetail) && (
        <div className="rp-card">
          <div className="rp-header" style={{ marginBottom: 12 }}>
            <div className="rp-title">
              <h2>
                Editor Resep Atomik — {recipeMenuDetail?.menu?.name || "Memuat…"}
              </h2>
              <small>
                Disimpan penuh melalui <code>PUT /api/menus/&#123;id&#125;/recipes</code>.{" "}
                HPP Menu saat ini:{" "}
                <b>
                  {recipeMenuDetail?.summary?.hpp_menu != null
                    ? formatRupiahString(recipeMenuDetail.summary.hpp_menu)
                    : "Resep belum lengkap"}
                </b>
              </small>
            </div>
            <button
              type="button"
              onClick={() => {
                setRecipeMenuDetail(null);
                setRecipeLines([]);
              }}
              disabled={busy}
            >
              Tutup
            </button>
          </div>

          {recipeLoading ? (
            <p className="rp-empty">Memuat resep…</p>
          ) : (
            <form onSubmit={handleSaveRecipe} className="rp-form-stack">
              {recipeLines.length === 0 ? (
                <p className="rp-empty">Resep masih kosong. Klik &ldquo;Tambah Bahan&rdquo; untuk menyusun komposisi menu.</p>
              ) : (
                recipeLines.map((line, idx) => {
                  const selectedIng = ingredients.find((g) => g.id === line.ingredient_id);
                  const unitOptions = selectedIng
                    ? compatibleUnitsFor(selectedIng.base_unit)
                    : [line.recipe_unit];
                  return (
                    <div key={`${idx}-${line.ingredient_id}`} className="rp-recipe-row">
                      <label className="rp-field">
                        Bahan Baku {line.is_deleted ? "(Sudah dihapus — ganti/hapus baris)" : ""}
                        <select
                          value={line.ingredient_id}
                          onChange={(e) => updateRecipeLine(idx, { ingredient_id: e.target.value })}
                          disabled={busy}
                        >
                          {line.is_deleted && (
                            <option value={line.ingredient_id}>
                              [TERHAPUS] {line.deleted_name || line.ingredient_id}
                            </option>
                          )}
                          {ingredients.map((ing) => (
                            <option key={ing.id} value={ing.id}>
                              {ing.name} ({ing.base_unit})
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="rp-field">
                        Takaran (<code>qty_required</code>)
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0.250"
                          value={line.qty_required}
                          onChange={(e) => updateRecipeLine(idx, { qty_required: e.target.value })}
                          disabled={busy}
                          required
                        />
                      </label>

                      <label className="rp-field">
                        Satuan Resep
                        <select
                          value={line.recipe_unit}
                          onChange={(e) => updateRecipeLine(idx, { recipe_unit: e.target.value })}
                          disabled={busy}
                        >
                          {unitOptions.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </label>

                      <button
                        type="button"
                        className="rp-btn-danger"
                        onClick={() => setRecipeLines((ls) => ls.filter((_, i) => i !== idx))}
                        disabled={busy}
                      >
                        Hapus
                      </button>
                    </div>
                  );
                })
              )}

              <div className="rp-actions" style={{ justifyContent: "space-between" }}>
                <button type="button" onClick={addRecipeLine} disabled={busy || ingredients.length === 0}>
                  <Icon name="plus" />
                  Tambah Bahan
                </button>
                <button type="submit" className="pri" disabled={busy}>
                  {busy ? "Menyimpan Resep…" : "Simpan Resep"}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

export default function MenuPage() {
  const { status } = useAuth();
  if (status !== "authenticated") {
    return <LegacyPage id={PAGE.MENU} />;
  }
  return <MenuLive />;
}
