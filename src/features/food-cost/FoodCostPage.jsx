import React, { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import {
  ALLOWED_UNITS,
  formatRupiahString,
  masterDataApi,
  normalizeDecimalString,
  parseRupiahInput,
} from "../../api/index.js";
import "../auth/auth.css";

const EMPTY_FORM = {
  code: "",
  name: "",
  base_unit: "kilogram",
  pack_qty: "",
  pack_price: "",
  supplier_name: "",
  supplier_wa: "",
};

function FoodCostLive() {
  const { toggleMenu } = useAppActions();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editingAvgCost, setEditingAvgCost] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await masterDataApi.listIngredients();
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat daftar bahan baku." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setEditingAvgCost(null);
    setForm(EMPTY_FORM);
  };

  const startEdit = (item) => {
    setMsg(null);
    setEditingId(item.id);
    setEditingAvgCost(item.avg_unit_cost);
    setForm({
      code: item.code || "",
      name: item.name || "",
      base_unit: item.base_unit || "kilogram",
      pack_qty: String(item.pack_qty ?? ""),
      pack_price: String(item.pack_price ?? ""),
      supplier_name: item.supplier_name || "",
      supplier_wa: item.supplier_wa || "",
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMsg(null);

    const name = form.name.trim();
    if (!name) {
      setMsg({ type: "err", text: "Nama bahan baku wajib diisi." });
      return;
    }
    const packQty = normalizeDecimalString(form.pack_qty);
    if (packQty === null || packQty.startsWith("-") || /^0+(\.0+)?$/.test(packQty)) {
      setMsg({ type: "err", text: "Isi kemasan (pack_qty) harus berupa angka lebih besar dari 0." });
      return;
    }
    const packPrice = parseRupiahInput(form.pack_price);
    if (packPrice === null || packPrice.startsWith("-")) {
      setMsg({ type: "err", text: "Harga kemasan (pack_price) tidak valid (contoh: 42000 atau 42.000)." });
      return;
    }

    const payload = {
      code: form.code,
      name,
      base_unit: form.base_unit,
      pack_qty: packQty,
      pack_price: packPrice,
      supplier_name: form.supplier_name,
      supplier_wa: form.supplier_wa,
    };

    setBusy(true);
    try {
      if (editingId) {
        await masterDataApi.updateIngredient(editingId, payload);
        setMsg({ type: "ok", text: `Bahan "${name}" diperbarui.` });
      } else {
        await masterDataApi.createIngredient(payload);
        setMsg({ type: "ok", text: `Bahan "${name}" ditambahkan.` });
      }
      resetForm();
      await load();
    } catch (err) {
      const codeHint = err?.status === 409 ? " (kode bahan sudah digunakan)" : "";
      setMsg({ type: "err", text: `${err?.message || "Gagal menyimpan bahan baku."}${codeHint}` });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Hapus bahan "${item.name}"? (Soft delete: resep lama akan ditandai belum lengkap.)`)) {
      return;
    }
    setMsg(null);
    setBusy(true);
    try {
      await masterDataApi.deleteIngredient(item.id);
      if (editingId === item.id) resetForm();
      setMsg({ type: "ok", text: `Bahan "${item.name}" dihapus (soft delete).` });
      await load();
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal menghapus bahan baku." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Bahan Baku & Food Cost">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Bahan Baku &amp; Food Cost</h1>
          <small>Master data bahan baku — <code>avg_unit_cost</code> (Weighted Average) dihitung server secara read-only.</small>
        </div>
        <button type="button" onClick={load} disabled={loading || busy}>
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
        <h2>{editingId ? "Edit Bahan Baku" : "Tambah Bahan Baku"}</h2>
        <p className="rp-desc">
          Semua nominal &amp; kuantitas dikirim sebagai string desimal akurat. Setelah ada histori pembelian terposting,{" "}
          <code>avg_unit_cost</code> hanya berubah dari transaksi yang disetujui.
        </p>

        <form onSubmit={handleSubmit} className="rp-form-stack">
          <div className="rp-grid">
            <label className="rp-field">
              Kode Bahan (opsional)
              <input
                type="text"
                placeholder="Contoh: AYM-01"
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                disabled={busy}
              />
            </label>

            <label className="rp-field">
              Nama Bahan *
              <input
                type="text"
                placeholder="Contoh: Ayam Fillet"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                disabled={busy}
                required
              />
            </label>

            <label className="rp-field">
              Satuan Dasar *
              <select
                value={form.base_unit}
                onChange={(e) => setForm((f) => ({ ...f, base_unit: e.target.value }))}
                disabled={busy}
              >
                {ALLOWED_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </label>

            <label className="rp-field">
              Isi per Kemasan (<code>pack_qty</code>) *
              <input
                type="text"
                inputMode="decimal"
                placeholder="Contoh: 1.000 atau 5"
                value={form.pack_qty}
                onChange={(e) => setForm((f) => ({ ...f, pack_qty: e.target.value }))}
                disabled={busy}
                required
              />
            </label>

            <label className="rp-field">
              Harga per Kemasan (Rp, <code>pack_price</code>) *
              <input
                type="text"
                inputMode="decimal"
                placeholder="Contoh: 30000"
                value={form.pack_price}
                onChange={(e) => setForm((f) => ({ ...f, pack_price: e.target.value }))}
                disabled={busy}
                required
              />
              <small>Pratinjau: {formatRupiahString(parseRupiahInput(form.pack_price))}</small>
            </label>

            {editingId && (
              <label className="rp-field">
                Biaya Rata-Rata Tertimbang (<code>avg_unit_cost</code>)
                <input
                  type="text"
                  value={`${formatRupiahString(editingAvgCost, { showDecimals: "always" })} / ${form.base_unit}`}
                  readOnly
                />
                <small>Read-only dari server (Weighted Average).</small>
              </label>
            )}

            <label className="rp-field">
              Nama Supplier (opsional)
              <input
                type="text"
                placeholder="Contoh: Supplier Ayam Jaya"
                value={form.supplier_name}
                onChange={(e) => setForm((f) => ({ ...f, supplier_name: e.target.value }))}
                disabled={busy}
              />
            </label>

            <label className="rp-field">
              No. WhatsApp Supplier (opsional)
              <input
                type="text"
                placeholder="Contoh: 6281200000001"
                value={form.supplier_wa}
                onChange={(e) => setForm((f) => ({ ...f, supplier_wa: e.target.value }))}
                disabled={busy}
              />
            </label>
          </div>

          <div className="rp-actions">
            {editingId && (
              <button type="button" onClick={resetForm} disabled={busy}>
                Batal Edit
              </button>
            )}
            <button type="submit" className="pri" disabled={busy}>
              {busy ? "Menyimpan…" : editingId ? "Simpan Perubahan" : "Tambah Bahan Baku"}
            </button>
          </div>
        </form>
      </div>

      <div className="rp-card">
        <h2>Daftar Bahan Baku ({items.length})</h2>
        <p className="rp-desc">Sumber data: <code>GET /api/ingredients</code>.</p>

        {loading ? (
          <p className="rp-empty">Memuat bahan baku…</p>
        ) : items.length === 0 ? (
          <p className="rp-empty">Belum ada bahan baku aktif. Tambahkan bahan pertama di atas.</p>
        ) : (
          <div className="rp-table-wrap">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Nama Bahan</th>
                  <th>Satuan</th>
                  <th className="num">Isi Kemasan</th>
                  <th className="num">Harga Kemasan</th>
                  <th className="num">Avg Unit Cost (RO)</th>
                  <th>Supplier</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td><code>{item.code || "—"}</code></td>
                    <td><b>{item.name}</b></td>
                    <td>{item.base_unit}</td>
                    <td className="num">{item.pack_qty}</td>
                    <td className="num">{formatRupiahString(item.pack_price)}</td>
                    <td className="num">
                      <b>{formatRupiahString(item.avg_unit_cost, { showDecimals: "nonzero" })}</b>
                      <small style={{ display: "block" }}>/ {item.base_unit}</small>
                    </td>
                    <td>
                      {item.supplier_name || "—"}
                      {item.supplier_wa && <small style={{ display: "block" }}>{item.supplier_wa}</small>}
                    </td>
                    <td>
                      <div className="rp-row-actions">
                        <button type="button" onClick={() => startEdit(item)} disabled={busy}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="rp-btn-danger"
                          onClick={() => handleDelete(item)}
                          disabled={busy}
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export default function FoodCostPage() {
  const { status } = useAuth();
  if (status !== "authenticated") {
    return <LegacyPage id={PAGE.FOOD_COST} />;
  }
  return <FoodCostLive />;
}
