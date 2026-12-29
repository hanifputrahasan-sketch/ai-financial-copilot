# Product Requirements Document (PRD) — Backend AI Financial Co-Pilot UMKM

| Atribut | Nilai |
| :--- | :--- |
| **Nama Produk** | AI Financial Co-Pilot UMKM (Fokus: Kuliner / F&B) |
| **Perancang Arsitektur** | Izwa Fahzan Ali |
| **Target Implementor** | AI Coding Agent & Tim Engineering |
| **Arsitektur Backend** | Rust (`tokio`, `Axum`, `tower-http`, `sqlx`) — *Feature-Based Modular Monolith* |
| **Database & Auth** | Supabase (PostgreSQL + Auth JWT + RLS + Private Storage Bucket) |
| **Status Dokumen** | Siap Eksekusi (MVP) |

> **Instruksi untuk AI Agent:** Gunakan dokumen ini sebagai *single source of truth*. Dilarang mengasumsikan tipe data `float`/`f64` untuk uang, dilarang membiarkan LLM menghitung angka keuangan atau menulis langsung ke `ledger_entries`, dan dilarang melewati dua gerbang *human-in-the-loop* (`PENDING_REVIEW` & `PENDING_APPROVAL`).

---

## 1. Tujuan Produk & Prinsip Non-Negosiasi

**Tujuan:** Membangun backend sistem pengelolaan keuangan dan perlindungan margin untuk UMKM kuliner yang mampu memproses bukti transaksi tercecer (foto nota, *screenshot* chat pesanan, CSV mutasi), menahan transaksi bermasalah untuk diverifikasi manusia, menghitung HPP/margin secara deterministik, dan menghasilkan rekomendasi skenario beserta draf pesan WhatsApp supplier.

### Prinsip Wajib (Hard Constraints)
1. **Deterministic Math, Agentic Reasoning:** LLM hanya membaca input tidak terstruktur, menyusun narasi peringatan, dan membuat draf pesan WA. Semua penjumlahan uang, konversi satuan, HPP, laba rugi, deteksi duplikat, dan ambang batas validasi **wajib** dikerjakan oleh kode Rust/SQL.
2. **Presisi Moneter:** Seluruh nominal uang wajib bertipe `rust_decimal::Decimal` di Rust dan `NUMERIC(14,2)` / `NUMERIC(14,4)` di PostgreSQL. Kuantitas wajib `NUMERIC(12,3)`. Dilarang memakai `f32`/`f64`/`FLOAT`.
3. **Human-in-the-Loop:**
   - AI dilarang menebak angka yang meragukan (`confidence < 0.85`).
   - AI dilarang menulis langsung ke `ledger_entries`; hasil ekstraksi hanya boleh masuk ke `staging_transactions`.
   - AI tidak memiliki akses kirim WhatsApp otomatis; hanya menghasilkan teks draf di `action_proposals.draft_message`.
4. **Multi-Tenant Isolation:** Setiap query DB wajib difilter berdasarkan `business_id` yang diekstrak dari JWT Supabase (diperkuat dengan *Row Level Security* di PostgreSQL).
5. **Di Luar Cakupan MVP (Jangan Dibangun):** Integrasi WhatsApp Business API langsung, *open banking* mutasi bank otomatis, manajemen stok gudang lengkap, multi-cabang, dan ubah harga otomatis ke platform ojol.

---

## 2. Tech Stack & Struktur Folder Wajib

**Crate Rust Utama:** `tokio`, `axum`, `tower-http`, `sqlx` (postgres, runtime-tokio, rust_decimal, uuid, chrono, json), `rust_decimal`, `serde`, `serde_json`, `reqwest`, `csv`, `sha2`, `uuid`, `chrono`, `thiserror`, `tracing`, `tracing-subscriber`, `jsonwebtoken`.

```text
src/
├── main.rs                    # Entry point, perakitan router & middleware
├── shared/                    # Infrastruktur umum (tanpa logika bisnis)
│   ├── config.rs              # Load .env (DATABASE_URL, SUPABASE_*, LLM_*, MAX_UPLOAD_MB)
│   ├── db.rs                  # Pool koneksi PostgreSQL Supabase (sqlx::PgPool)
│   ├── auth.rs                # Axum Extractor/Middleware verifikasi JWT Supabase -> AuthContext { user_id, business_id }
│   ├── error.rs               # AppError pusat -> JSON { error_code, message, request_id }
│   ├── events.rs              # tokio::sync::broadcast untuk SSE real-time
│   ├── llm_client.rs          # Wrapper reqwest ke REST API LLM + timeout & retry
│   └── storage.rs             # Upload/download Supabase Storage privat + SHA-256
└── features/
    ├── auth/                  # Profil bisnis (businesses) & akun (user_profiles)
    ├── master_data/           # ingredients, menu_items, recipe_ingredients
    ├── intake/                # Upload nota/chat/CSV, CSV parser deterministik, Ingestion Agent
    ├── review/                # rules.rs, antrean staging, approve (transaksi atomik) / reject
    ├── ledger/                # Buku besar resmi, dashboard summary, laba rugi (basis kas)
    ├── margin_copilot/        # calculator.rs, margin watcher, 3 skenario, drafting_agent.rs
    ├── audit/                 # Pencatatan & query audit_logs (append-only)
    └── copilot_chat/          # Tanya-jawab read-only SQL tool calling + copilot_messages
```

**Konvensi File di Tiap Fitur:** `mod.rs`, `routes.rs`, `dto.rs`, `service.rs`, `repository.rs`, `error.rs` (+ file domain khusus seperti `rules.rs`, `calculator.rs`, `agent.rs`).

---

## 3. Spesifikasi Database (Supabase PostgreSQL — 12 Tabel)

AI Agent wajib membuat file migrasi SQL (`migrations/0001_init.sql`) dengan 12 tabel berikut:

1. **`businesses`** (`id` UUID PK, `name` TEXT, `logo_url` TEXT, `opening_balance` `NUMERIC(14,2)` DEFAULT 0, `settings` JSONB DEFAULT `'{}'`).
2. **`user_profiles`** (`id` UUID PK REFERENCES `auth.users(id)`, `business_id` UUID FK `businesses`, `full_name` TEXT, `role` TEXT).
3. **`copilot_messages`** (`id` UUID PK, `business_id` UUID FK, `role` CHECK IN (`'user'`,`'assistant'`), `content` TEXT, `created_at` TIMESTAMPTZ).
4. **`ingredients`** (`id` UUID PK, `business_id` UUID FK, `code` TEXT, `name` TEXT, `base_unit` CHECK IN (`'gram'`,`'kilogram'`,`'ml'`,`'liter'`,`'pcs'`), `pack_qty` `NUMERIC(12,3)`, `pack_price` `NUMERIC(14,2)`, `avg_unit_cost` `NUMERIC(14,4)`, `supplier_name` TEXT, `supplier_wa` TEXT, `is_deleted` BOOLEAN DEFAULT false).
5. **`menu_items`** (`id` UUID PK, `business_id` UUID FK, `name` TEXT, `price_offline` `NUMERIC(14,2)`, `price_online` `NUMERIC(14,2)`, `online_commission_pct` `NUMERIC(5,2)`, `target_margin_pct` `NUMERIC(6,2)`).
6. **`recipe_ingredients`** (PK `(menu_item_id, ingredient_id)`, `qty_required` `NUMERIC(12,3) > 0`, `recipe_unit` TEXT).
7. **`raw_documents`** (`id` UUID PK, `business_id` UUID FK, `source_type` CHECK IN (`'receipt_photo'`,`'chat_screenshot'`,`'csv_mutation'`), `storage_path` TEXT, `checksum_sha256` TEXT **tanpa UNIQUE** agar duplikat tetap masuk review, `pipeline_status` CHECK IN (`'UPLOADED'`,`'EXTRACTED'`,`'EXTRACTION_FAILED'`,`'PENDING_REVIEW'`,`'POSTED'`,`'ANALYZED'`,`'PENDING_APPROVAL'`,`'EXECUTED'`), `error_message` TEXT, `created_at` TIMESTAMPTZ).
8. **`staging_transactions`** (`id` UUID PK, `document_id` UUID FK, `business_id` UUID FK, `ingredient_id` UUID FK nullable, `category` TEXT, `tx_date` DATE, `qty` `NUMERIC(12,3)`, `unit_price` `NUMERIC(14,4)`, `total_amount` `NUMERIC(14,2)`, `extracted_payload` JSONB, `field_confidences` JSONB, `flag_reasons` JSONB DEFAULT `'[]'`, `review_status` CHECK IN (`'PENDING_REVIEW'`,`'AUTO_APPROVED'`,`'APPROVED'`,`'REJECTED'`)).
9. **`ledger_entries`** (`id` UUID PK, `business_id` UUID FK, `source_staging_id` UUID FK, `idempotency_key` TEXT **UNIQUE**, `category` TEXT, `tx_date` DATE, `ingredient_id` UUID FK nullable, `qty` `NUMERIC(12,3)`, `unit_cost` `NUMERIC(14,4)`, `total_amount` `NUMERIC(14,2)` bertanda `+`/`-`, `recorded_at` TIMESTAMPTZ).
10. **`margin_alerts`** (`id` UUID PK, `business_id` UUID FK, `menu_item_id` UUID FK, `ledger_id` UUID FK, `channel` CHECK IN (`'OFFLINE'`,`'ONLINE'`), `old_hpp` `NUMERIC(14,2)`, `new_hpp` `NUMERIC(14,2)`, `old_margin_pct` `NUMERIC(6,2)`, `new_margin_pct` `NUMERIC(6,2)`, `narrative` TEXT, `status` CHECK IN (`'OPEN'`,`'RESOLVED'`,`'DISMISSED'`)).
11. **`action_proposals`** (`id` UUID PK, `alert_id` UUID FK, `strategy_type` CHECK IN (`'PRICE_ADJUST'`,`'BUNDLING'`,`'SUPPLIER_NEGOTIATION'`), `simulation_payload` JSONB, `draft_message` TEXT, `approval_status` CHECK IN (`'PENDING_APPROVAL'`,`'APPROVED'`,`'OVERRIDDEN'`,`'REJECTED'`), `decided_at` TIMESTAMPTZ).
12. **`audit_logs`** (`id` BIGSERIAL PK, `business_id` UUID FK, `actor_type` CHECK IN (`'AGENT'`,`'HUMAN'`,`'SYSTEM'`), `entity_type` TEXT, `entity_id` UUID, `action` TEXT, `before_state` JSONB, `after_state` JSONB, `created_at` TIMESTAMPTZ).

**Trigger Wajib:** `BEFORE UPDATE OR DELETE ON audit_logs` harus mengeksekusi fungsi PL/pgSQL yang memanggil `RAISE EXCEPTION 'audit_logs is append-only'`.

---

## 4. Persyaratan Fungsional & Kriteria Penerimaan (Acceptance Criteria)

### FR-1: Autentikasi & Profil Bisnis (`features/auth`)
- Middleware `shared/auth.rs` memvalidasi `Authorization: Bearer <supabase_jwt>` pada semua endpoint `/api/*`.
- Endpoint `GET / PATCH /api/profile` membaca/memperbarui `businesses` (`name`, `logo_url`, `opening_balance`, `settings`) dan `user_profiles` (`full_name`).
- **AC:** Request tanpa JWT atau JWT tidak valid wajib mengembalikan `401 Unauthorized` dengan format `AppError`.

### FR-2: Master Data & Resep (`features/master_data`)
- CRUD `ingredients`, `menu_items`, dan `PUT /api/menus/:id/recipes` (ganti penuh komposisi resep dalam satu transaksi DB).
- Hapus bahan baku menggunakan *soft delete* (`is_deleted = true`).
- **AC:** Sistem menolak `qty_required <= 0` atau satuan di luar `['gram','kilogram','ml','liter','pcs']` dengan `400 Bad Request`.

### FR-3: Multi-Source Intake (`features/intake`)
- `POST /api/documents/upload` menerima `multipart/form-data` (maks. 5 MB, format JPG/PNG/WebP/CSV).
- Simpan file ke bucket privat Supabase Storage, hitung `checksum_sha256`, simpan `raw_documents` status `UPLOADED`, langsung kembalikan `202 Accepted` beserta `document_id`, lalu jalankan ekstraksi di `tokio::spawn`.
- Untuk `csv_mutation`, gunakan crate `csv` deterministik (tanpa LLM). Untuk foto nota & chat, panggil LLM multimodal via `shared/llm_client.rs` yang menghasilkan JSON terstruktur + `field_confidences`.
- Jika LLM *timeout* atau JSON gagal di-parse, ubah status ke `EXTRACTION_FAILED` beserta `error_message` dan pancarkan event SSE.
- **AC:** Setiap perubahan status (`UPLOADED` → `EXTRACTED` → `PENDING_REVIEW`/`POSTED`/`EXTRACTION_FAILED`) terkirim via `GET /api/events/stream` (SSE).

### FR-4: Rule Validator & Human Review Queue (`features/review`)
- `review/rules.rs` adalah fungsi murni (*pure function*) yang menahan baris ke `PENDING_REVIEW` jika salah satu terpenuhi:
  1. Ada field angka kritis dengan `confidence < 0.85` → flag `LOW_CONFIDENCE`.
  2. `checksum_sha256` file sama, atau kombinasi `(tx_date, total_amount, category)` sudah ada → flag `DUPLICATE`.
  3. Deviasi harga satuan pembelian baru `> 30%` dari `avg_unit_cost` → flag `PRICE_SPIKE`.
- `POST /api/staging/:id/approve` menjalankan **transaksi DB atomik**:
  1. `SELECT ... FROM staging_transactions WHERE id = $1 FOR UPDATE` dan pastikan status masih `PENDING_REVIEW` (jika tidak, kembalikan `409 Conflict` / `REVIEW_ALREADY_APPROVED`).
  2. Insert ke `ledger_entries` dengan `idempotency_key` deterministik dari `source_staging_id`.
  3. Jika transaksi pembelian bahan baku, perbarui `avg_unit_cost` (*Weighted Average*), lalu hitung ulang HPP & margin seluruh menu terdampak.
  4. Jika ada menu yang turun **≥ 5 poin persentase (pp)**, buat `margin_alerts` + 3 `action_proposals` dan ubah status dokumen ke `PENDING_APPROVAL` (bila aman, ke `ANALYZED`).
  5. Tulis `audit_logs` untuk aktor `HUMAN` dan `SYSTEM`.
  6. `COMMIT`. **Setelah commit selesai**, panggil LLM narasi di luar transaksi DB dan pancarkan event SSE.
- **AC:** Memanggil endpoint `approve` dua kali berturut-turut untuk ID yang sama tidak boleh membuat duplikat di `ledger_entries`.

### FR-5: Buku Besar, Dashboard & Laba Rugi (`features/ledger`)
- `GET /api/dashboard/summary`, `GET /api/ledger`, `GET /api/reports/pnl?from=YYYY-MM-DD&to=YYYY-MM-DD`.
- Wajib memisahkan penamaan field API `hpp_kas` (total pengeluaran kategori `Bahan baku` & `Kemasan`) dengan `hpp_menu` (estimasi resep per porsi).
- Saldo kas akhir selalu dihitung: `businesses.opening_balance + SUM(ledger_entries.total_amount)`.
- **AC:** Saat fitur HPP dinonaktifkan (`assume_hpp = false`), `opex` tidak boleh dikurangi `hpp_kas`. Semua pembagian wajib memakai `NULLIF(penyebut, 0)`.

### FR-6: Margin Co-Pilot, Simulasi & Draf WA (`features/margin_copilot`)
- `calculator.rs` wajib mengimplementasikan seluruh rumus di Bagian 5 secara deterministik dan memiliki *unit test* tanpa DB.
- `POST /api/alerts/:id/proposals/:pid/approve` menyimpan pilihan/override pemilik, memanggil `drafting_agent.rs` untuk menyusun draf WA negosiasi supplier berdasarkan histori belanja aktual, mengubah status ke `EXECUTED`, dan menulis `audit_logs`.
- **AC:** Draf WA tersimpan di DB dan dikembalikan ke frontend; backend tidak pernah memanggil API pengiriman WhatsApp eksternal.

### FR-7: Audit Log & Co-Pilot Chat (`features/audit`, `features/copilot_chat`)
- `GET /api/audit-logs?entity_id=...` membaca jejak `AGENT`, `HUMAN`, `SYSTEM`.
- `GET / POST /api/copilot/chat` menyimpan pesan ke `copilot_messages` dan hanya memberi LLM akses *tool calling* baca-saja (*read-only*) ke query agregasi SQL.

---

## 5. Kontrak Rumus Deterministik (`calculator.rs` & `rules.rs`)

| Rumus | Ekspresi Matematis | Aturan / Guardrail |
| :--- | :--- | :--- |
| Konversi Satuan ($f$) | sama=`1`; `g→kg`/`ml→L`=`0.001`; `kg→g`/`L→ml`=`1000` | Selain itu = `NULL` (tidak kompatibel) |
| Biaya Bahan Resep | $\text{round}((q \times f \times g.\text{price}) / g.\text{qty})$ | `NULL` jika bahan `is_deleted`, qty/price `≤ 0`, atau $f$ `NULL` |
| HPP Menu | $\sum \text{Biaya Bahan}_i$ | `NULL` jika resep kosong atau ada 1 baris `NULL` |
| Food Cost (%) | $(\text{HPP}_{\text{menu}} / \text{NULLIF}(P, 0)) \times 100$ | ≤35% Terkendali; 35–45% Perlu Diperhatikan; >45% Tinggi |
| Margin Offline (%) | $((P_{\text{offline}} - \text{HPP}_{\text{menu}}) / \text{NULLIF}(P_{\text{offline}}, 0)) \times 100$ | — |
| Net Rev Online | $P_{\text{online}} \times (1 - k/100)$ | $k$ = `online_commission_pct` |
| Margin Online (%) | $((\text{Net Rev Online} - \text{HPP}_{\text{menu}}) / \text{NULLIF}(\text{Net Rev Online}, 0)) \times 100$ | — |
| Deviasi Harga (%) | $(|\text{Harga Baru} - \text{avg\_unit\_cost}| / \text{NULLIF}(\text{avg\_unit\_cost}, 0)) \times 100$ | Tahan ke `PENDING_REVIEW` jika `> 30%` |
| Δ Margin (pp) | $\text{Margin}_{\text{lama}}(\%) - \text{Margin}_{\text{baru}}(\%)$ | Picu `margin_alerts` jika `≥ 5 pp` |
| Opsi A: Target Harga | $\text{HPP}_{\text{menu}} / ((1 - m_{\text{target}}/100) \times (1 - k/100))$ | Untuk offline, gunakan $k = 0$ |
| Opsi B: Bundling | $((\text{Net Rev}_{\text{bundle}} - \sum \text{HPP}_{\text{item}}) / \text{NULLIF}(\text{Net Rev}_{\text{bundle}}, 0)) \times 100$ | — |
| Opsi C: Diskon Supplier | $\text{Harga Bahan} \times (1 - d/100)$ | Hitung ulang HPP menu & margin |
| Laba Rugi (Basis Kas) | $\text{gross} = \text{inc} - \text{hpp\_kas}$; $\text{opex} = \text{out} - \text{hpp\_kas}$; $\text{net} = \text{inc} - \text{out}$ | Pengeluaran turun = status baik (`up`); `0%` = netral |

---

## 6. Format JSON Standar

### Payload `POST /api/staging/:id/approve`
```json
{
  "ingredient_id": "8b7d4e12-0000-0000-0000-000000000000",
  "tx_date": "2026-12-29",
  "qty": "5.000",
  "unit_price": "42000.00",
  "total_amount": "-210000.00",
  "category": "Bahan baku",
  "resolution_note": "Pilih Kandidat B (nota buram dikonfirmasi pemilik)"
}
```

### Format Error Pusat (`shared/error.rs`)
```json
{
  "error_code": "REVIEW_ALREADY_APPROVED",
  "message": "Transaksi ini sudah disahkan sebelumnya dan tidak dapat diproses ulang.",
  "request_id": "req_01J9Z4K..."
}
```

---

## 7. Urutan Eksekusi untuk AI Agent (Milestones)

1. **M1 — Fondasi & Migrasi:** Inisialisasi `Cargo.toml`, `.env.example`, `src/shared/*`, serta `migrations/0001_init.sql` (12 tabel + trigger `audit_logs` + RLS).
2. **M2 — Pure Logic & Unit Tests:** Implementasikan `features/margin_copilot/calculator.rs`, `features/review/rules.rs`, dan CSV parser di `features/intake/`. Pastikan `cargo test` hijau.
3. **M3 — Alur Deterministik End-to-End:** Selesaikan `auth`, `master_data`, `review`, `ledger`, dan `audit` hingga alur *staging → approve atomik → ledger → alert → audit log* teruji penuh.
4. **M4 — Agen LLM & SSE:** Sambungkan `intake/agent.rs`, narasi `margin_analyst_agent`, `drafting_agent`, `copilot_chat`, dan stream SSE `/api/events/stream`.
5. **M5 — Verifikasi Golden Demo:** Uji 3 skenario nyata (foto nota buram dengan kenaikan harga >30%, tangkapan layar chat pesanan, dan CSV mutasi QRIS/ojol) beserta uji *idempotency* unggahan duplikat.