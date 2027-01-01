import React, { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import {
  documentsApi,
  formatRupiahString,
  ledgerApi,
  masterDataApi,
  MAX_UPLOAD_BYTES,
  normalizeDecimalString,
  parseRupiahInput,
  stagingApi,
} from "../../api/index.js";
import { localDate } from "../../domain/period.js";
import "../auth/auth.css";

const PRESET_CATEGORIES = [
  "Penjualan",
  "QRIS",
  "GoFood",
  "GrabFood",
  "Bahan baku",
  "Kemasan",
  "Operasional",
  "Lainnya",
];

const SOURCE_LABELS = {
  receipt_photo: "Foto Nota (AI)",
  chat_screenshot: "Screenshot Chat (AI)",
  csv_mutation: "Mutasi CSV",
  manual_entry: "Input Manual",
};

const DOC_ACCEPT = {
  receipt_photo: "image/jpeg,image/png,image/webp",
  chat_screenshot: "image/jpeg,image/png,image/webp",
  csv_mutation: ".csv,text/csv",
};

const FLAG_STYLE = {
  DUPLICATE: "danger",
  PRICE_SPIKE: "danger",
  LOW_CONFIDENCE: "",
  MISSING_REQUIRED_FIELD: "",
};

function TransactionsLive() {
  const { toggleMenu } = useAppActions();
  const { sseStatus, subscribeSse } = useAuth();

  const [tab, setTab] = useState("review"); // "upload" | "manual" | "review" | "ledger"
  const [msg, setMsg] = useState(null);
  const [retryCountdown, setRetryCountdown] = useState(0);

  // Shared master ingredients (for optional purchase matching)
  const [ingredients, setIngredients] = useState([]);

  // Tab 1: Upload & Documents
  const [sourceType, setSourceType] = useState("csv_mutation");
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [docsLoading, setDocsLoading] = useState(false);

  // Tab 2: Manual Entry
  const [manual, setManual] = useState({
    tx_date: localDate(),
    direction: "INCOME",
    amount: "",
    categoryPreset: "Penjualan",
    customCategory: "",
    description: "",
    merchant_name: "",
    payment_method: "",
    notes: "",
    ingredient_id: "",
    qty: "",
    unit_price: "",
  });
  const [manualBusy, setManualBusy] = useState(false);

  // Tab 3: Staging Review Queue
  const [stagingFilter, setStagingFilter] = useState("PENDING_REVIEW");
  const [stagingRows, setStagingRows] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [stagingLoading, setStagingLoading] = useState(false);
  const [editingRowId, setEditingRowId] = useState(null);
  const [overrideForm, setOverrideForm] = useState({});
  const [rejectReason, setRejectReason] = useState("");
  const [reviewBusyId, setReviewBusyId] = useState(null);

  // Tab 4: Read-only Ledger
  const [ledgerFilters, setLedgerFilters] = useState({
    from: "",
    to: "",
    category: "",
    limit: "100",
  });
  const [ledgerRows, setLedgerRows] = useState([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Countdown banner for HTTP 429 Retry-After
  useEffect(() => {
    if (retryCountdown <= 0) return;
    const t = setTimeout(() => setRetryCountdown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [retryCountdown]);

  const loadDocuments = useCallback(async () => {
    setDocsLoading(true);
    try {
      const data = await documentsApi.listDocuments({ limit: 50 });
      setDocuments(Array.isArray(data) ? data : []);
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat riwayat dokumen." });
    } finally {
      setDocsLoading(false);
    }
  }, []);

  const loadPendingCount = useCallback(async () => {
    try {
      const rows = await stagingApi.listStaging({ status: "PENDING_REVIEW", limit: 200 });
      setPendingCount(Array.isArray(rows) ? rows.length : 0);
    } catch {
      // Abaikan error count background agar UI tidak terganggu.
    }
  }, []);

  const loadStaging = useCallback(async (statusFilter = stagingFilter) => {
    setStagingLoading(true);
    try {
      const rows = await stagingApi.listStaging({
        status: statusFilter === "ALL" ? undefined : statusFilter,
        limit: 100,
      });
      const list = Array.isArray(rows) ? rows : [];
      setStagingRows(list);
      if (statusFilter === "PENDING_REVIEW") {
        setPendingCount(list.length);
      }
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat antrean review staging." });
    } finally {
      setStagingLoading(false);
    }
  }, [stagingFilter]);

  const loadLedger = useCallback(async (filters = ledgerFilters) => {
    setLedgerLoading(true);
    try {
      const rows = await ledgerApi.listLedger({
        from: filters.from || undefined,
        to: filters.to || undefined,
        category: filters.category || undefined,
        limit: filters.limit || "100",
      });
      setLedgerRows(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat buku besar." });
    } finally {
      setLedgerLoading(false);
    }
  }, [ledgerFilters]);

  useEffect(() => {
    masterDataApi
      .listIngredients()
      .then((list) => setIngredients(Array.isArray(list) ? list : []))
      .catch(() => {});
    loadDocuments();
    loadStaging("PENDING_REVIEW");
    loadLedger(ledgerFilters);
  }, []); // Muat awal semua panel utama

  // Real-time refresh lewat SSE header Bearer
  useEffect(() => {
    return subscribeSse((ev) => {
      if (!ev) return;
      if (
        ev.event === "document_status" ||
        ev.event === "margin_alert_created" ||
        ev.event === "proposal_executed"
      ) {
        loadDocuments();
        loadPendingCount();
        loadStaging(stagingFilter);
        if (ev.data?.pipeline_status === "POSTED" || ev.data?.pipeline_status === "ANALYZED") {
          loadLedger(ledgerFilters);
        }
      }
    });
  }, [subscribeSse, loadDocuments, loadPendingCount, loadStaging, loadLedger, stagingFilter, ledgerFilters]);

  const handleApiError = (err, fallback) => {
    if (err?.status === 429) {
      const secs = err.retryAfterSecs || 0;
      if (secs > 0) setRetryCountdown(secs);
      setMsg({
        type: "warn",
        text: `${err.message}${secs > 0 ? ` (tunggu ${secs} detik)` : ""}`,
      });
      return;
    }
    if (err?.status === 409) {
      setMsg({ type: "warn", text: `Konflik: ${err.message}` });
      return;
    }
    setMsg({ type: "err", text: err?.message || fallback });
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (!selectedFile) {
      setMsg({ type: "err", text: "Pilih file terlebih dahulu." });
      return;
    }
    if (selectedFile.size > MAX_UPLOAD_BYTES) {
      setMsg({ type: "err", text: "Ukuran file melebihi batas maksimum 5 MB." });
      return;
    }

    setUploading(true);
    try {
      const res = await documentsApi.uploadDocument({ sourceType, file: selectedFile });
      setMsg({
        type: "ok",
        text:
          sourceType === "csv_mutation"
            ? `Upload CSV diterima (HTTP 202, status: ${res.pipeline_status}). Auto-approved: ${res.auto_approved_count}, perlu review: ${res.pending_review_count}, error baris: ${res.row_error_count}.`
            : `Upload diterima (HTTP 202, status: ${res.pipeline_status}). Ekstraksi AI berjalan di latar belakang — hasil akan masuk ke Antrean Review.`,
      });
      setSelectedFile(null);
      await Promise.all([loadDocuments(), loadStaging(stagingFilter), loadPendingCount(), loadLedger(ledgerFilters)]);
    } catch (err) {
      handleApiError(err, "Gagal mengunggah dokumen.");
    } finally {
      setUploading(false);
    }
  };

  const handleRetryDoc = async (doc) => {
    setMsg(null);
    try {
      await documentsApi.retryDocument(doc.id);
      setMsg({ type: "ok", text: `Permintaan retry untuk dokumen ${doc.id.slice(0, 8)} dikirim (HTTP 202).` });
      await loadDocuments();
    } catch (err) {
      handleApiError(err, "Gagal menjalankan retry dokumen.");
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    setMsg(null);

    const parsedAmount = parseRupiahInput(manual.amount);
    if (!parsedAmount || parsedAmount.startsWith("-") || /^0+(\.0+)?$/.test(parsedAmount)) {
      setMsg({ type: "err", text: "Nominal wajib berupa angka positif lebih besar dari 0 (tanpa tanda minus)." });
      return;
    }

    const resolvedCategory =
      manual.categoryPreset === "__CUSTOM__"
        ? manual.customCategory.trim()
        : manual.categoryPreset;
    if (!resolvedCategory) {
      setMsg({ type: "err", text: "Kategori transaksi wajib diisi." });
      return;
    }

    const payload = {
      tx_date: manual.tx_date,
      direction: manual.direction,
      amount: parsedAmount,
      category: resolvedCategory,
      description: manual.description,
      merchant_name: manual.merchant_name,
      payment_method: manual.payment_method,
      notes: manual.notes,
    };

    if (manual.direction === "EXPENSE" && manual.ingredient_id) {
      payload.ingredient_id = manual.ingredient_id;
      if (manual.qty.trim()) {
        const q = normalizeDecimalString(manual.qty);
        if (!q || q.startsWith("-") || /^0+(\.0+)?$/.test(q)) {
          setMsg({ type: "err", text: "Kuantitas (qty) harus lebih besar dari 0." });
          return;
        }
        payload.qty = q;
      }
      if (manual.unit_price.trim()) {
        const up = parseRupiahInput(manual.unit_price);
        if (!up || up.startsWith("-")) {
          setMsg({ type: "err", text: "Harga satuan tidak valid." });
          return;
        }
        payload.unit_price = up;
      }
    }

    setManualBusy(true);
    try {
      const created = await stagingApi.createManualStaging(payload);
      const flags = Array.isArray(created.flag_reasons) && created.flag_reasons.length
        ? ` (Flag: ${created.flag_reasons.join(", ")})`
        : "";
      setMsg({
        type: "ok",
        text: `Transaksi manual masuk ke Antrean Review (PENDING_REVIEW)${flags}. Setujui di tab Review agar tercatat di Buku Besar.`,
      });
      setManual((m) => ({
        ...m,
        amount: "",
        description: "",
        merchant_name: "",
        notes: "",
        qty: "",
        unit_price: "",
      }));
      setStagingFilter("PENDING_REVIEW");
      setTab("review");
      await Promise.all([loadStaging("PENDING_REVIEW"), loadDocuments()]);
    } catch (err) {
      handleApiError(err, "Gagal menyimpan input manual.");
    } finally {
      setManualBusy(false);
    }
  };

  const openEditStaging = (row) => {
    setEditingRowId(row.id);
    setRejectReason("");
    setOverrideForm({
      ingredient_id: row.ingredient_id || "",
      tx_date: row.tx_date || "",
      category: row.category || "",
      qty: row.qty != null ? String(row.qty) : "",
      unit_price: row.unit_price != null ? String(row.unit_price) : "",
      total_amount: row.total_amount != null ? String(row.total_amount) : "",
      resolution_note: "",
    });
  };

  const handleApprove = async (row, useOverride) => {
    setMsg(null);
    setReviewBusyId(row.id);
    try {
      const payload = useOverride
        ? {
            ingredient_id: overrideForm.ingredient_id || undefined,
            tx_date: overrideForm.tx_date || undefined,
            category: overrideForm.category || undefined,
            qty: overrideForm.qty || undefined,
            unit_price: overrideForm.unit_price || undefined,
            total_amount: overrideForm.total_amount || undefined,
            resolution_note: overrideForm.resolution_note || undefined,
          }
        : {};
      const res = await stagingApi.approveStaging(row.id, payload);
      const alertNote =
        Array.isArray(res.margin_alert_ids) && res.margin_alert_ids.length > 0
          ? ` Memicu ${res.margin_alert_ids.length} peringatan margin baru!`
          : "";
      setMsg({
        type: "ok",
        text: `Transaksi disetujui dan masuk Buku Besar.${alertNote}`,
      });
      setEditingRowId(null);
      await Promise.all([loadStaging(stagingFilter), loadPendingCount(), loadLedger(ledgerFilters), loadDocuments()]);
    } catch (err) {
      handleApiError(err, "Gagal menyetujui transaksi staging.");
      if (err?.status === 409) {
        await loadStaging(stagingFilter);
      }
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleReject = async (row) => {
    setMsg(null);
    setReviewBusyId(row.id);
    try {
      await stagingApi.rejectStaging(row.id, {
        reason: editingRowId === row.id ? rejectReason : "",
      });
      setMsg({ type: "ok", text: "Transaksi staging ditolak." });
      if (editingRowId === row.id) setEditingRowId(null);
      await Promise.all([loadStaging(stagingFilter), loadPendingCount(), loadDocuments()]);
    } catch (err) {
      handleApiError(err, "Gagal menolak transaksi staging.");
      if (err?.status === 409) {
        await loadStaging(stagingFilter);
      }
    } finally {
      setReviewBusyId(null);
    }
  };

  return (
    <section aria-label="Transaksi & Review">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Transaksi, Upload &amp; Review</h1>
          <small>
            Semua input AI, CSV, maupun manual melewati gerbang <b>PENDING_REVIEW</b> sebelum masuk Buku Besar.
          </small>
        </div>
        <span className={`rp-badge ${sseStatus === "connected" ? "ok" : "warn"}`}>
          {sseStatus === "connected" ? "Live SSE" : "SSE offline"}
        </span>
      </div>

      {msg && (
        <div className={`rp-alert ${msg.type}`} role="status">
          {msg.text}
          {retryCountdown > 0 && <b> — tunggu {retryCountdown}d sebelum kirim ulang.</b>}
        </div>
      )}

      <div className="rp-tabs" role="tablist" aria-label="Tab Transaksi">
        <button type="button" role="tab" aria-selected={tab === "upload"} onClick={() => setTab("upload")}>
          Upload Bukti (AI &amp; CSV)
        </button>
        <button type="button" role="tab" aria-selected={tab === "manual"} onClick={() => setTab("manual")}>
          Input Manual
        </button>
        <button type="button" role="tab" aria-selected={tab === "review"} onClick={() => setTab("review")}>
          Antrean Review {pendingCount > 0 && <span className="rp-badge warn" style={{ marginLeft: 4 }}>{pendingCount}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "ledger"} onClick={() => setTab("ledger")}>
          Buku Besar (Ledger)
        </button>
      </div>

      {/* TAB 1: UPLOAD BUKTI */}
      {tab === "upload" && (
        <>
          <div className="rp-card">
            <h2>Upload Bukti Transaksi</h2>
            <p className="rp-desc">
              Mendukung <code>csv_mutation</code> (deterministik), <code>receipt_photo</code> (AI OCR), dan{" "}
              <code>chat_screenshot</code> (AI OCR). Batas ukuran 5 MB.
            </p>
            <form onSubmit={handleUpload} className="rp-form-stack">
              <div className="rp-grid">
                <label className="rp-field">
                  Jenis Dokumen (<code>source_type</code>)
                  <select
                    value={sourceType}
                    onChange={(e) => {
                      setSourceType(e.target.value);
                      setSelectedFile(null);
                    }}
                    disabled={uploading}
                  >
                    <option value="csv_mutation">Mutasi CSV (csv_mutation)</option>
                    <option value="receipt_photo">Foto Nota Pembelian (receipt_photo)</option>
                    <option value="chat_screenshot">Screenshot Chat Pesanan (chat_screenshot)</option>
                  </select>
                </label>

                <label className="rp-field">
                  Pilih File (maks. 5 MB)
                  <input
                    key={sourceType}
                    type="file"
                    accept={DOC_ACCEPT[sourceType]}
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    disabled={uploading}
                  />
                </label>
              </div>
              <div className="rp-actions">
                <button type="submit" className="pri" disabled={uploading || !selectedFile || retryCountdown > 0}>
                  {uploading ? "Mengunggah…" : retryCountdown > 0 ? `Tunggu ${retryCountdown}d` : "Upload Dokumen"}
                </button>
              </div>
            </form>
          </div>

          <div className="rp-card">
            <div className="rp-header" style={{ marginBottom: 8 }}>
              <h2 style={{ marginRight: "auto" }}>Riwayat Dokumen ({documents.length})</h2>
              <button type="button" onClick={loadDocuments} disabled={docsLoading}>
                Muat Ulang
              </button>
            </div>
            {docsLoading ? (
              <p className="rp-empty">Memuat riwayat dokumen…</p>
            ) : documents.length === 0 ? (
              <p className="rp-empty">Belum ada dokumen yang diunggah.</p>
            ) : (
              <div className="rp-table-wrap">
                <table className="rp-table">
                  <thead>
                    <tr>
                      <th>Sumber</th>
                      <th>Status Pipeline</th>
                      <th>Checksum</th>
                      <th>Catatan Error</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.map((doc) => {
                      const canRetry =
                        doc.pipeline_status === "EXTRACTION_FAILED" &&
                        (doc.source_type === "receipt_photo" || doc.source_type === "chat_screenshot");
                      return (
                        <tr key={doc.id}>
                          <td>
                            <b>{SOURCE_LABELS[doc.source_type] || doc.source_type}</b>
                            <small style={{ display: "block" }}><code>{doc.id.slice(0, 8)}</code></small>
                          </td>
                          <td>
                            <span
                              className={`rp-badge ${
                                doc.pipeline_status === "EXTRACTION_FAILED"
                                  ? "err"
                                  : doc.pipeline_status === "PENDING_REVIEW"
                                    ? "warn"
                                    : "ok"
                              }`}
                            >
                              {doc.pipeline_status}
                            </span>
                          </td>
                          <td><code>{String(doc.checksum_sha256 || "").slice(0, 12)}…</code></td>
                          <td><small>{doc.error_message || "—"}</small></td>
                          <td>
                            {canRetry ? (
                              <button type="button" onClick={() => handleRetryDoc(doc)} disabled={retryCountdown > 0}>
                                Retry Ekstraksi
                              </button>
                            ) : (
                              <small>—</small>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* TAB 2: INPUT MANUAL */}
      {tab === "manual" && (
        <div className="rp-card">
          <h2>Input Transaksi / Penjualan Manual</h2>
          <p className="rp-desc">
            Input manual dikirim ke <code>POST /api/staging/manual</code> dan <b>selalu masuk Antrean Review (PENDING_REVIEW)</b>{" "}
            — tidak langsung menulis ke Buku Besar. Nominal dikirim positif; server memberi tanda <code>+</code>/<code>−</code>.
          </p>
          <form onSubmit={handleManualSubmit} className="rp-form-stack">
            <div className="rp-grid">
              <label className="rp-field">
                Tanggal Transaksi *
                <input
                  type="date"
                  value={manual.tx_date}
                  onChange={(e) => setManual((m) => ({ ...m, tx_date: e.target.value }))}
                  required
                />
              </label>

              <label className="rp-field">
                Arah Arus Kas *
                <select
                  value={manual.direction}
                  onChange={(e) =>
                    setManual((m) => ({
                      ...m,
                      direction: e.target.value,
                      categoryPreset: e.target.value === "INCOME" ? "Penjualan" : "Bahan baku",
                    }))
                  }
                >
                  <option value="INCOME">Pemasukan / Penjualan (+)</option>
                  <option value="EXPENSE">Pengeluaran (−)</option>
                </select>
              </label>

              <label className="rp-field">
                Nominal (Rp, positif &gt; 0) *
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Contoh: 150000 atau 150.000,00"
                  value={manual.amount}
                  onChange={(e) => setManual((m) => ({ ...m, amount: e.target.value }))}
                  required
                />
                <small>Pratinjau: {formatRupiahString(parseRupiahInput(manual.amount))}</small>
              </label>

              <label className="rp-field">
                Kategori *
                <select
                  value={manual.categoryPreset}
                  onChange={(e) => setManual((m) => ({ ...m, categoryPreset: e.target.value }))}
                >
                  {PRESET_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  <option value="__CUSTOM__">+ Kategori kustom…</option>
                </select>
              </label>

              {manual.categoryPreset === "__CUSTOM__" && (
                <label className="rp-field">
                  Nama Kategori Kustom *
                  <input
                    type="text"
                    placeholder="Contoh: ShopeeFood"
                    value={manual.customCategory}
                    onChange={(e) => setManual((m) => ({ ...m, customCategory: e.target.value }))}
                    required
                  />
                </label>
              )}

              <label className="rp-field">
                Deskripsi (opsional)
                <input
                  type="text"
                  placeholder="Contoh: Rekap penjualan kasir pagi"
                  value={manual.description}
                  onChange={(e) => setManual((m) => ({ ...m, description: e.target.value }))}
                />
              </label>

              <label className="rp-field">
                Merchant / Supplier (opsional)
                <input
                  type="text"
                  placeholder="Contoh: Toko Ayam Jaya"
                  value={manual.merchant_name}
                  onChange={(e) => setManual((m) => ({ ...m, merchant_name: e.target.value }))}
                />
              </label>

              <label className="rp-field">
                Metode Pembayaran (opsional)
                <input
                  type="text"
                  placeholder="Contoh: QRIS / Tunai / Transfer"
                  value={manual.payment_method}
                  onChange={(e) => setManual((m) => ({ ...m, payment_method: e.target.value }))}
                />
              </label>

              {manual.direction === "EXPENSE" && (
                <>
                  <label className="rp-field">
                    Tautkan Bahan Baku (opsional)
                    <select
                      value={manual.ingredient_id}
                      onChange={(e) => setManual((m) => ({ ...m, ingredient_id: e.target.value }))}
                    >
                      <option value="">— Bukan pembelian bahan spesifik —</option>
                      {ingredients.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.code ? `[${g.code}] ` : ""}{g.name} ({g.base_unit})
                        </option>
                      ))}
                    </select>
                  </label>
                  {manual.ingredient_id && (
                    <>
                      <label className="rp-field">
                        Kuantitas (qty)
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="5.000"
                          value={manual.qty}
                          onChange={(e) => setManual((m) => ({ ...m, qty: e.target.value }))}
                        />
                      </label>
                      <label className="rp-field">
                        Harga Satuan (Rp, opsional)
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="42000"
                          value={manual.unit_price}
                          onChange={(e) => setManual((m) => ({ ...m, unit_price: e.target.value }))}
                        />
                      </label>
                    </>
                  )}
                </>
              )}

              <label className="rp-field" style={{ gridColumn: "1 / -1" }}>
                Catatan Tambahan (opsional)
                <textarea
                  rows="2"
                  placeholder="Catatan verifikasi"
                  value={manual.notes}
                  onChange={(e) => setManual((m) => ({ ...m, notes: e.target.value }))}
                />
              </label>
            </div>

            <div className="rp-actions">
              <button type="submit" className="pri" disabled={manualBusy}>
                {manualBusy ? "Mengirim ke Review…" : "Kirim ke Antrean Review"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: ANTREAN REVIEW */}
      {tab === "review" && (
        <div className="rp-card">
          <div className="rp-header" style={{ marginBottom: 12 }}>
            <h2 style={{ marginRight: "auto" }}>Antrean Review Staging ({stagingRows.length})</h2>
            <select
              aria-label="Filter status review"
              value={stagingFilter}
              onChange={(e) => {
                setStagingFilter(e.target.value);
                loadStaging(e.target.value);
              }}
            >
              <option value="PENDING_REVIEW">PENDING_REVIEW</option>
              <option value="APPROVED">APPROVED</option>
              <option value="AUTO_APPROVED">AUTO_APPROVED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="ALL">Semua Status</option>
            </select>
            <button type="button" onClick={() => loadStaging(stagingFilter)} disabled={stagingLoading}>
              Muat Ulang
            </button>
          </div>

          {stagingLoading ? (
            <p className="rp-empty">Memuat antrean review…</p>
          ) : stagingRows.length === 0 ? (
            <p className="rp-empty">Tidak ada transaksi pada filter {stagingFilter}.</p>
          ) : (
            stagingRows.map((row) => {
              const flags = Array.isArray(row.flag_reasons) ? row.flag_reasons : [];
              const meta = row.extracted_payload || {};
              const isPending = row.review_status === "PENDING_REVIEW";
              const isEditing = editingRowId === row.id;
              const isBusy = reviewBusyId === row.id;

              return (
                <article key={row.id} className="rp-review-item">
                  <div className="rp-review-head">
                    <div>
                      <b>{row.category || "(Kategori kosong)"}</b>{" "}
                      <span className="rp-pill-tag">{SOURCE_LABELS[meta.source] || meta.source || "staging"}</span>
                      <div className="mu" style={{ marginTop: 2 }}>
                        Tanggal: {row.tx_date || "—"}
                        {meta.description ? ` · ${meta.description}` : ""}
                        {meta.merchant_name ? ` · ${meta.merchant_name}` : ""}
                        {meta.payment_method ? ` · ${meta.payment_method}` : ""}
                      </div>
                      {(flags.length > 0 || meta.arithmetic_mismatch) && (
                        <div className="rp-flags">
                          {flags.map((f) => (
                            <span key={f} className={`rp-flag ${FLAG_STYLE[f] || ""}`}>
                              {f}
                            </span>
                          ))}
                          {meta.arithmetic_mismatch && (
                            <span className="rp-flag danger">ARITHMETIC_MISMATCH</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <b style={{ fontSize: 16 }}>{formatRupiahString(row.total_amount)}</b>
                      <small style={{ display: "block" }}>{row.review_status}</small>
                    </div>
                  </div>

                  {row.field_confidences && Object.keys(row.field_confidences).length > 0 && (
                    <small style={{ display: "block", marginBottom: 8 }}>
                      Confidence:{" "}
                      {Object.entries(row.field_confidences)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(", ")}
                    </small>
                  )}

                  {isPending && isEditing && (
                    <div className="rp-form-stack" style={{ margin: "12px 0", padding: 12, background: "var(--bg)", borderRadius: 10 }}>
                      <div className="rp-grid">
                        <label className="rp-field">
                          Tanggal
                          <input
                            type="date"
                            value={overrideForm.tx_date}
                            onChange={(e) => setOverrideForm((f) => ({ ...f, tx_date: e.target.value }))}
                          />
                        </label>
                        <label className="rp-field">
                          Kategori
                          <input
                            type="text"
                            value={overrideForm.category}
                            onChange={(e) => setOverrideForm((f) => ({ ...f, category: e.target.value }))}
                          />
                        </label>
                        <label className="rp-field">
                          Total Bertanda (<code>+</code> masuk / <code>-</code> keluar)
                          <input
                            type="text"
                            inputMode="decimal"
                            value={overrideForm.total_amount}
                            onChange={(e) => setOverrideForm((f) => ({ ...f, total_amount: e.target.value }))}
                          />
                        </label>
                        <label className="rp-field">
                          Bahan Baku (opsional)
                          <select
                            value={overrideForm.ingredient_id}
                            onChange={(e) => setOverrideForm((f) => ({ ...f, ingredient_id: e.target.value }))}
                          >
                            <option value="">— Tanpa bahan baku —</option>
                            {ingredients.map((g) => (
                              <option key={g.id} value={g.id}>{g.name} ({g.base_unit})</option>
                            ))}
                          </select>
                        </label>
                        <label className="rp-field">
                          Qty (opsional)
                          <input
                            type="text"
                            inputMode="decimal"
                            value={overrideForm.qty}
                            onChange={(e) => setOverrideForm((f) => ({ ...f, qty: e.target.value }))}
                          />
                        </label>
                        <label className="rp-field">
                          Harga Satuan (opsional)
                          <input
                            type="text"
                            inputMode="decimal"
                            value={overrideForm.unit_price}
                            onChange={(e) => setOverrideForm((f) => ({ ...f, unit_price: e.target.value }))}
                          />
                        </label>
                        <label className="rp-field" style={{ gridColumn: "1 / -1" }}>
                          Catatan Pengesahan / Alasan Tolak
                          <input
                            type="text"
                            placeholder="Catatan opsional"
                            value={overrideForm.resolution_note}
                            onChange={(e) => {
                              setOverrideForm((f) => ({ ...f, resolution_note: e.target.value }));
                              setRejectReason(e.target.value);
                            }}
                          />
                        </label>
                      </div>
                      <div className="rp-actions">
                        <button type="button" onClick={() => setEditingRowId(null)} disabled={isBusy}>
                          Batal Koreksi
                        </button>
                        <button type="button" className="rp-btn-danger" onClick={() => handleReject(row)} disabled={isBusy}>
                          Tolak
                        </button>
                        <button type="button" className="pri" onClick={() => handleApprove(row, true)} disabled={isBusy}>
                          {isBusy ? "Memproses…" : "Simpan Koreksi & Setujui"}
                        </button>
                      </div>
                    </div>
                  )}

                  {isPending && !isEditing && (
                    <div className="rp-actions" style={{ marginTop: 8 }}>
                      <button type="button" onClick={() => openEditStaging(row)} disabled={isBusy}>
                        Koreksi Field
                      </button>
                      <button type="button" className="rp-btn-danger" onClick={() => handleReject(row)} disabled={isBusy}>
                        Tolak
                      </button>
                      <button type="button" className="pri" onClick={() => handleApprove(row, false)} disabled={isBusy}>
                        {isBusy ? "Memproses…" : "Setujui (Approve)"}
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: BUKU BESAR (READ-ONLY) */}
      {tab === "ledger" && (
        <div className="rp-card">
          <h2>Buku Besar (Read-Only)</h2>
          <p className="rp-desc">
            Sumber data: <code>GET /api/ledger</code>. Hanya berisi transaksi yang sudah lolos gerbang review/approval.
          </p>
          <form
            className="row"
            style={{ alignItems: "flex-end", gap: 10, marginBottom: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              loadLedger(ledgerFilters);
            }}
          >
            <label className="rp-field" style={{ minWidth: 150 }}>
              Dari
              <input
                type="date"
                value={ledgerFilters.from}
                onChange={(e) => setLedgerFilters((f) => ({ ...f, from: e.target.value }))}
              />
            </label>
            <label className="rp-field" style={{ minWidth: 150 }}>
              Sampai
              <input
                type="date"
                value={ledgerFilters.to}
                onChange={(e) => setLedgerFilters((f) => ({ ...f, to: e.target.value }))}
              />
            </label>
            <label className="rp-field" style={{ minWidth: 150 }}>
              Kategori
              <input
                type="text"
                placeholder="Semua kategori"
                value={ledgerFilters.category}
                onChange={(e) => setLedgerFilters((f) => ({ ...f, category: e.target.value }))}
              />
            </label>
            <label className="rp-field" style={{ width: 90 }}>
              Limit
              <input
                type="number"
                min="1"
                max="500"
                value={ledgerFilters.limit}
                onChange={(e) => setLedgerFilters((f) => ({ ...f, limit: e.target.value }))}
              />
            </label>
            <button type="submit" className="pri" disabled={ledgerLoading}>
              Filter
            </button>
          </form>

          {ledgerLoading ? (
            <p className="rp-empty">Memuat buku besar…</p>
          ) : ledgerRows.length === 0 ? (
            <p className="rp-empty">Belum ada transaksi tercatat di buku besar.</p>
          ) : (
            <div className="rp-table-wrap">
              <table className="rp-table">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Kategori</th>
                    <th className="num">Qty</th>
                    <th className="num">Unit Cost</th>
                    <th className="num">Total Amount</th>
                    <th>Idempotency Key</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerRows.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.tx_date}</td>
                      <td><b>{entry.category}</b></td>
                      <td className="num">{entry.qty ?? "—"}</td>
                      <td className="num">{entry.unit_cost != null ? formatRupiahString(entry.unit_cost) : "—"}</td>
                      <td className="num"><b>{formatRupiahString(entry.total_amount)}</b></td>
                      <td><small><code>{entry.idempotency_key}</code></small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function TransactionsPage() {
  const { status } = useAuth();
  if (status !== "authenticated") {
    return <LegacyPage id={PAGE.TRANSACTIONS} />;
  }
  return <TransactionsLive />;
}
