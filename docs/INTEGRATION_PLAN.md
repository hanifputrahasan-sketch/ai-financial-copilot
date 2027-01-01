# Rencana Integrasi Frontend ↔ Backend — AI Financial Copilot UMKM

> **Status Dokumen:** Audit READ-ONLY (Tahap 0 & Tahap 1 selesai). Belum ada kode integrasi yang diubah.  
> **Branch Aktif:** `feat/mvp-integration` (HEAD `6152b88`)  
> **Tanggal Audit:** 2027-01-01

---

## 1. Baseline Build, Test & Konfigurasi (Tahap 0)

| Pemeriksaan | Target | Hasil | Catatan |
|---|---|---|---|
| `git status --short` | Root | Bersih | Tidak ada perubahan lokal sebelum penulisan dokumen ini. |
| Diff `0001` | `backend/migrations/0001_init.sql` vs `supabase/migrations/0001_init_schema.sql` | **Identik** | Tidak ada perbedaan isi. |
| `.gitignore` | Root & `supabase/.gitignore` | **Aman** | Mengabaikan `.env`, `.env.*` (kecuali `!.env.example`), `target/`, `node_modules/`, `dist/`, `.temp/`, `.branches/`. |
| `backend/.env.example` | Backend | **Aman** | `SUPABASE_STORAGE_BUCKET=transaction-documents` cocok dengan `0004_storage.sql`. Seluruh variabel limiter LLM (`LLM_RATE_LIMIT_PER_MINUTE=10`, `LLM_DAILY_QUOTA_PER_BUSINESS=50`, `LLM_GLOBAL_DAILY_QUOTA=200`, `LLM_MAX_OUTPUT_TOKENS=4096`) terdokumentasi tanpa secret. *Catatan:* fallback kode di `backend/src/shared/config.rs:101` masih `"documents"`, jadi deployment wajib mengisi `SUPABASE_STORAGE_BUCKET=transaction-documents`. |
| `cargo check` | `backend/` | **PASS** (exit `0`) | 10 warning `dead_code` bawaan lama, 0 error. |
| `cargo test` | `backend/` | **PASS** (`53 passed; 0 failed`) | Termasuk test `llm_limiter`, `llm_client`, `calculator`, `rules`, `auth`, `events`, dan `copilot_chat`. |
| `npm test` | Root frontend (`node --test`) | **PASS** (`145 passed; 0 failed`) | `node_modules/` sudah terpasang; seluruh tes legacy/domain/repository hijau. |
| `npm run build` | Root frontend (`vite build`) | **PASS** (exit `0`) | 87 modul tertransformasi; bundle `dist/assets/index-r7SZoIz6.js` (374.20 kB). |

---

## 2. Temuan Audit SQL (`supabase/migrations/0002`–`0004`)

> **Peringatan:** `supabase/migrations/0001_init_schema.sql` sudah mencakup trigger `audit_logs`, helper `public.current_business_id()` (`SET search_path = ''`, `REVOKE`/`GRANT`), `ENABLE ROW LEVEL SECURITY` pada 12 tabel, dan policy isolasi tenant lengkap dengan `WITH CHECK`. **Jangan jalankan `0002_triggers.sql` maupun `0003_rls.sql` apa adanya ke database bersama.**

| File | Temuan | Dampak Jika Dijalankan di Atas `0001` | Rekomendasi |
|---|---|---|---|
| `0002_triggers.sql` | 1. **Kolom tidak ada:** `update_updated_at_column()` dan 7 trigger (`trg_businesses_updated_at`, `trg_user_profiles_updated_at`, `trg_ingredients_updated_at`, `trg_menu_items_updated_at`, `trg_raw_documents_updated_at`, `trg_staging_tx_updated_at`, `trg_margin_alerts_updated_at`) mengakses `NEW.updated_at`, padahal ke-7 tabel di `0001_init_schema.sql` **tidak memiliki kolom `updated_at`**. <br>2. **Duplikasi trigger:** `trg_audit_logs_no_update` + `prevent_audit_log_modification()` menduplikasi `trg_audit_logs_append_only` + `public.prevent_audit_logs_mutation()` di `0001` (baris 263–276). <br>3. Kedua fungsi tidak memakai `SET search_path = ''`. | **Runtime Error** pada setiap operasi `UPDATE` ke 7 tabel tersebut (`record "new" has no field "updated_at"`). | **Lewati / arsipkan** `0002_triggers.sql` bila tidak diperlukan; jika tim memang butuh `updated_at`, buat migrasi baru yang `ALTER TABLE ... ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ` terlebih dahulu tanpa menduplikasi trigger `audit_logs`. |
| `0003_rls.sql` | 1. **Penutup policy `recipe_ingredients` (baris 42–47):** Tanda kurung dan `;` **valid secara sintaks** (`FOR ALL USING (menu_item_id IN (SELECT id FROM menu_items WHERE business_id = public.current_user_business_id()));`), namun **tidak punya `WITH CHECK`** (berbeda dengan `0001` baris 358–372 yang juga memvalidasi kepemilikan `ingredients.business_id`). <br>2. **Kolom tidak ada pada `action_proposals` (baris 60–61):** `USING (business_id = public.current_user_business_id())`, padahal tabel `action_proposals` di `0001` (baris 224–240) **tidak punya kolom `business_id`** (hanya `alert_id -> margin_alerts.id`). <br>3. **Duplikasi helper & policy:** Mendefinisikan `public.current_user_business_id()` (tanpa `SET search_path = ''` dan tanpa `REVOKE`/`GRANT`) serta 12 policy duplikat yang memperlonggar `businesses` & `user_profiles` menjadi `FOR ALL`. | **Gagal eksekusi SQL** pada `action_proposals` (`column "business_id" does not exist`), serta melemahkan isolasi RLS bila lolos sebagian. | **Jangan jalankan** `0003_rls.sql`; seluruh RLS yang benar dan ketat sudah aktif lewat `0001_init_schema.sql`. |
| `0004_storage.sql` | 1. Bucket privat `transaction-documents` (`public = false`, batas 5 MB, MIME `image/jpeg`, `image/png`, `image/webp`, `text/csv`) **valid** dan selaras dengan `backend/.env.example` serta `MAX_UPLOAD_MB=5`. <br>2. **Policy `SELECT` (baris 12–16) & `INSERT` (baris 18–22):** kondisi `bucket_id = 'transaction-documents'` **sudah ada dan sintaksnya valid**. <br>3. **Ketergantungan fungsi salah:** Kedua policy memanggil `public.current_user_business_id()` (dari `0003_rls.sql`), bukan **`public.current_business_id()`** (dari `0001_init_schema.sql`). | Gagal dijalankan jika `0003_rls.sql` dilewati (`function public.current_user_business_id() does not exist`). *(Backend Rust memakai service role key sehingga melewati RLS Storage, tetapi tetap wajib mewaspadai error `401`/`403` bila key berformat `sb_secret_...`.)* | Ganti `public.current_user_business_id()` → `public.current_business_id()` (perlu persetujuan tim sebelum mengedit migrasi Supabase). |

---

## 3. Audit Arsitektur Frontend & Strategi Penyambungan `<LegacyPage>`

### Kondisi Saat Ini
- **Seluruh 10 halaman di `src/features/`** masih berupa wrapper tipis `<LegacyPage id={PAGE.*} />`:
  - `DashboardPage` (0), `TransactionsPage` (1), `MenuPage` (2), `FoodCostPage` (3), `ReportsPage` (4), `CopilotPage` (5), `InsightsPage` (6), `SettingsPage` (7), `BusinessProfilePage` (8), `AccountPage` (9).
- Seluruh UI, state lokal, filter, dialog, dan mock data (`INSG`, `NT`, `SET`, `AC`, `P/X/cat/ins/menu` dashboard) berada di `src/services/prototypeSource.js` (442 baris).
- `src/store/dataStore.js` dan `src/legacy/dataAdapter.js` bersifat **100% sinkron** (`useSyncExternalStore` + `localStorageAdapter.js`, `stamp()` berbasis `JSON.stringify`, `fromRow()`/`toRow()` array posisi, tidak ada konsep `loading`, `error HTTP`, `401`, `409`, `429 Retry-After`, maupun async status `UPLOADED -> PENDING_REVIEW -> POSTED`).
- Tidak ada halaman/gate untuk **Login Supabase Auth**, **Onboarding**, **Upload Dokumen**, **Review Staging (`PENDING_REVIEW`)**, **Margin Alerts + Proposal WA (`PENDING_APPROVAL`)**, maupun **Audit Logs**.
- `vite.config.js` belum memiliki dev proxy `/api` (dan backend hanya mengizinkan CORS dari `CORS_ALLOWED_ORIGINS`, default `http://localhost:5173`).

### Strategi Teraman yang Diusulkan: **Migrasi UI Bertahap Berbasis API Client + Shell React (Bukan Memaksa `apiAdapter` ke `legacy/dataAdapter.js`)**
Memaksa API async + gerbang manusia (`PENDING_REVIEW`/`PENDING_APPROVAL`) ke dalam kontrak sinkron `window.appData` (`legacy/dataAdapter.js`) berisiko tinggi karena:
1. Prototype langsung menganggap mutasi selesai secara sinkron (`if (!done(appData.save...))`), tidak mendukung `Promise`, status `202 Accepted`, maupun `409`/`429`.
2. Prototype masih menghitung ulang angka uang di client lewat `window.domain` (`src/domain/*.js`) menggunakan float JS — melanggar aturan **single source of truth di backend**.
3. Data sensitif/fitur inti (Auth JWT, SSE `fetch` streaming, Upload multipart, Staging, Alert + 3 Proposal WA, Audit Logs) tidak pernah ada di `prototypeSource.js`.

**Rekomendasi:**
1. **Biarkan `src/legacy/` dan tes parity lama (`145/145`) tetap utuh sementara waktu** sebagai referensi tampilan & jaring pengaman regresi.
2. Buat lapisan API & Auth murni di React (`src/api/client.js`, `src/api/sseClient.js`, `src/api/repositories/*`, `src/features/auth/*`) dengan:
   - Vite env khusus frontend publik saja: `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (dilarang menaruh `SUPABASE_SERVICE_ROLE_KEY`, `LLM_API_KEY`, `DATABASE_URL`).
   - Penanganan uang sebagai **string** + formatter murni berbasis string/BigInt (tanpa `parseFloat`/`Number` untuk perhitungan).
   - Penanganan global `401` (redirect login), `409` (conflict/double-approve), `429` (baca `Retry-After` & pesan bahasa Indonesia).
3. **Ganti `<LegacyPage>` satu per satu** menjadi komponen React asli yang membaca data langsung dari backend (dimulai dari jalur Golden Demo: Auth/Onboarding → Master Data → Upload & Staging → Dashboard & Laporan → Margin Alerts/Proposal WA → AI Co-Pilot → Audit Logs).
4. Setelah seluruh halaman aktif berpindah ke React asli, baru nonaktifkan `useLegacyRuntime()` / hapus `src/legacy/` dan `src/data/storage/localStorageAdapter.js`.

---

## 4. Audit Rumus Uang, HPP, Margin & Laba Rugi (`src/domain/*.js` vs Backend)

| File / Fungsi Frontend | Masalah Float JS / Ketidaksesuaian dengan Backend (`calculator.rs` & `rules.rs`) | Dampak |
|---|---|---|
| `src/domain/money.js` (`roundRupiah`, `rp`, `pct`) | Memakai `Math.round(n)` (float IEEE-754) dan `Number.prototype.toLocaleString`. Untuk nilai setengah negatif/pecahan desimal panjang bisa berbeda dari `rust_decimal` `RoundingStrategy::MidpointAwayFromZero`. `pct` memformat maksimal 1 desimal (backend mengembalikan `NUMERIC` skala 2 desimal sebagai string, mis. `"35.00"`). | Potensi selisih tampilan dan pembulatan antara UI vs API. |
| `src/domain/recipe.js` (`unitPrice`, `ingredientCost`, `recipeCost`) | 1. `unitPrice = roundRupiah(price / qty)` memakai **harga beli terakhir**, sedangkan backend memakai **`avg_unit_cost` (*Weighted Average*, skala 4 desimal)** dari riwayat `ledger_entries` (lihat `calculate_weighted_avg_unit_cost`). <br>2. `ingredientCost` memakai float `qty * factor * price / qty` lalu `Math.round`, bukan `Decimal` dengan `MidpointAwayFromZero`. | Nilai HPP per resep di frontend **tidak akan cocok** dengan `hpp_menu` backend setelah pembelian bahan ke-2 dst. |
| `src/domain/recipe.js` (`foodCostPct`, `grossMargin`, `referencePrice`) | 1. `foodCostPct` tidak menjaga pembagian oleh nol (`price === 0` → `Infinity`/`NaN`), sedangkan backend mengembalikan `null`. <br>2. `grossMargin` hanya menghitung **offline** (`price - cost`); belum mendukung `price_online` & **`online_commission_pct`** (`net_rev_online`). <br>3. `referencePrice(cost, targetPercent, 500)` memakai target **food cost %** tanpa komisi ojol (`Math.ceil(((cost / targetPercent) * 100) / step) * step`), sedangkan backend Option A (`calculate_price_adjust_proposal`) memakai **`target_margin_pct` dan `online_commission_pct`** (`hpp_menu / ((1 - m/100) * (1 - k/100))`), dinormalisasi ke 2 desimal dulu sebelum `ceil` kelipatan Rp500. | Harga acuan dan margin online akan salah bila dihitung di frontend. |
| `src/domain/recipe.js` (`averageFoodCost`, `totalEstimatedCost`, `ingredientUsageCost`) | Menggunakan `demoSold` (mock) dan tidak ada di backend. | Jangan dipakai sebagai sumber angka keuangan produksi. |
| `src/domain/report.js` (`summarize`, `HPP_CATEGORIES`) | 1. Saat `assumeHpp === false`, frontend mengembalikan `hpp: null, gross: null, net: null`, **sedangkan backend (`calculate_cash_pnl`)** tetap mengembalikan `hpp_kas` mentah, `effective_hpp_kas = "0.00"`, `gross_profit = income`, `opex = total_outflow` (tidak dikurangi `hpp_kas`), dan `net_profit = income - total_outflow`! <br>2. Frontend belum membedakan label **`hpp_kas`** (basis kas dari `ledger_entries`) vs **`hpp_menu`** (basis resep dari `menu_items`/`recipe_ingredients`). | Makna kartu Laba Kotor, Opex, dan Laba Bersih bisa tertukar bila UI masih memanggil `summarize()`. |
| `src/domain/transaction.js` (`totals`, `expenseByCategory`, `change`, `CATEGORIES`) | 1. `totals` & `expenseByCategory` menjumlahkan float JS. <br>2. `change()` mengembalikan persen mentah tanpa `trend_status` (`up`/`down`/`neutral`), di mana untuk **pengeluaran** penurunan seharusnya bernilai positif (`up`), dan `0%` / pembanding `0` bernilai `neutral` (backend `calculate_period_change`). <br>3. Daftar kategori frontend memakai `"Listrik, air, gas"` dan `"Penjualan"` — perlu diselaraskan / fleksibel menerima kategori hasil CSV/LLM (mis. `"QRIS"`, `"GoFood"`, `"GrabFood"`, `"Listrik"`). | Warna indikator tren & filter kategori bisa tidak konsisten dengan backend. |
| `src/domain/period.js` (`PRESET_RANGES`) | Preset `thisMonth` membandingkan ke tanggal sama bulan lalu (`1–N bulan lalu`), sedangkan backend `GET /api/reports/pnl?from&to` menghitung `previousRange` dengan **panjang hari yang sama** tepat sebelum `from` (`compute_previous_period`). | Saat preset `thisMonth` lintas bulan 30/31/28 hari, pembanding UI lama vs API bisa berbeda 1–2 hari. Frontend wajib menampilkan `comparison.previous_from` & `comparison.previous_to` dari respons API. |

**Kesimpulan Aturan Emas Integrasi:** Di mode integrasi API, frontend **tidak boleh** memanggil `recipe.js`/`report.js`/`transaction.js` untuk menghitung nominal uang/HPP/margin/P&L. Seluruh nominal dikirim & diterima sebagai **string desimal** dan hanya diformat untuk tampilan (`formatRupiahString("15000.00")` → `"Rp15.000"`).

---

## 5. Tabel Gap Analisis (29 Path / 37 Operasi HTTP Backend vs Frontend)

| Backend Endpoint | Metode | Frontend Page | Repo Frontend | Status | Yang Kurang |
|---|---|---|---|---|---|
| `/health` | `GET` | — (System / Banner) | Tidak ada | **Belum Ada** | Opsional indikator status koneksi backend. |
| `/ready` | `GET` | — (System / Banner) | Tidak ada | **Belum Ada** | Opsional indikator kesiapan DB. |
| `/api/auth/me` | `GET` | *Belum ada* (Login/Guard) | Tidak ada | **Belum Ada** | Supabase Auth (`@supabase/supabase-js`), guard sesi JWT, redirect ke onboarding bila `404`. |
| `/api/onboarding` | `POST` | *Belum ada* (OnboardingPage) | Tidak ada | **Belum Ada** | Form `business_name`, `full_name`, `opening_balance`, dan `settings` aturan bisnis. |
| `/api/profile` | `GET`, `PATCH` | `BusinessProfilePage` (8), `SettingsPage` (7), `AccountPage` (9) — `<LegacyPage>` | `businessRepository.js` (localStorage) | **Mock / Gap** | Sinkron ke `opening_balance`, `logo_url`, `full_name`, dan `settings` (`assume_hpp`, `food_cost_low_pct`, `food_cost_high_pct`, `price_spike_threshold_pct`, `confidence_threshold`, `margin_drop_alert_pp`). Fitur ganti password/sesi harus lewat Supabase Auth. |
| `/api/ingredients` | `GET`, `POST` | `MenuPage` (2) tab Bahan — `<LegacyPage>` | `ingredientRepository.js` (localStorage) | **Mock / Gap** | Field `code`, `base_unit`, `pack_qty`, `pack_price`, `avg_unit_cost` (read-only/weighted avg), `supplier_name`, `supplier_wa`. |
| `/api/ingredients/{id}` | `GET`, `PATCH`, `DELETE` | `MenuPage` (2) tab Bahan — `<LegacyPage>` | `ingredientRepository.js` (localStorage) | **Mock / Gap** | Sambung ke API + soft delete + tangani `409` konflik `code`. |
| `/api/menus` | `GET`, `POST` | `MenuPage` (2), `FoodCostPage` (3) — `<LegacyPage>` | `menuRepository.js` (localStorage) | **Mock / Gap** | Field `price_offline`, `price_online`, `online_commission_pct`, `target_margin_pct`, dan tampilan **`hpp_menu`**, `food_cost_offline_pct`, `food_cost_offline_status`, `margin_offline_pct`, `margin_online_pct` dari server. |
| `/api/menus/{id}` | `GET`, `PATCH`, `DELETE` | `MenuPage` (2), `FoodCostPage` (3) — `<LegacyPage>` | `menuRepository.js` (localStorage) | **Mock / Gap** | Detail menu + resep + summary; tangani `409` saat hapus menu yang masih direferensikan. |
| `/api/menus/{id}/recipes` | `PUT` | `MenuPage` (2) tab Resep — `<LegacyPage>` | `menuRepository.js` (localStorage) | **Mock / Gap** | Kirim seluruh array `ingredients: [{ ingredient_id, qty_required, recipe_unit }]` secara atomik (validasi satuan kompatibel & anti-duplikat). |
| `/api/documents` | `GET` | `TransactionsPage` (1) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Riwayat upload dokumen beserta `pipeline_status`, `checksum_sha256`, `error_message`. |
| `/api/documents/{id}` | `GET` | `TransactionsPage` (1) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Polling/status detail dokumen + update real-time via SSE. |
| `/api/documents/upload` | `POST` | `TransactionsPage` (1) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Upload multipart (`source_type`: `csv_mutation` / `receipt_photo` / `chat_screenshot`, maks 5 MB), tangani `202 Accepted`, `413`, `502`, dan **`429 Retry-After`**. |
| `/api/documents/{id}/retry` | `POST` | `TransactionsPage` (1) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Tombol ulangi ekstraksi khusus dokumen berstatus `EXTRACTION_FAILED` (tangani `409` & `429`). |
| `/api/staging` | `GET` | *Belum ada* (Antrean Review) | Tidak ada | **Belum Ada** | **Gerbang wajib `PENDING_REVIEW`:** filter `status`, `document_id`, tampilkan `flag_reasons` (`MISSING_REQUIRED_FIELD`, `LOW_CONFIDENCE`, `DUPLICATE`, `PRICE_SPIKE`), `field_confidences`, `arithmetic_mismatch`. |
| `/api/staging/{id}` | `GET` | *Belum ada* (Detail Review) | Tidak ada | **Belum Ada** | Drawer/halaman verifikasi & koreksi field sebelum approve. |
| `/api/staging/{id}/approve` | `POST` | *Belum ada* (Aksi Review) | Tidak ada | **Belum Ada** | Kirim koreksi opsional (`ingredient_id`, `tx_date`, `qty`, `unit_price`, `total_amount`, `category`, `resolution_note`); tampilkan `updated_avg_unit_cost` & `margin_alert_ids`; tangani **`409 REVIEW_ALREADY_APPROVED`**. |
| `/api/staging/{id}/reject` | `POST` | *Belum ada* (Aksi Review) | Tidak ada | **Belum Ada** | Tolak baris staging dengan `reason` opsional; tangani `409`. |
| `/api/ledger` | `GET` | `TransactionsPage` (1) — `<LegacyPage>` | `transactionRepository.js` (localStorage) | **Mock / Gap** | Ledger **read-only** hasil posting staging (tidak ada `POST/PATCH/DELETE /api/ledger` langsung!). Filter `from`, `to`, `category`, `limit`. |
| `/api/dashboard/summary` | `GET` | `DashboardPage` (0) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Tampilkan `opening_balance`, `ending_cash_balance`, `pending_review_count`, `open_margin_alerts_count`, **`cash_pnl_all_time.hpp_kas`**, dan **`menu_hpp_summaries[].hpp_menu`** secara terpisah jelas. |
| `/api/reports/pnl` | `GET` | `ReportsPage` (4) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Kirim query `from` & `to`, tampilkan `current`, `previous`, `comparison` (memakai `previous_from`/`previous_to` dan `trend_status` dari server). |
| `/api/alerts` | `GET` | `InsightsPage` (6) — `<LegacyPage>` | Tidak ada | **Mock / Gap** | **Gerbang wajib `PENDING_APPROVAL`:** ganti `INSG` mock dengan `margin_alerts` (`OPEN`/`RESOLVED`/`DISMISSED`) + 3 `action_proposals` + narasi `analyst_agent`. |
| `/api/alerts/{id}` | `GET` | `InsightsPage` (6) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Detail alert (`old_hpp`, `new_hpp`, `old_margin_pct`, `new_margin_pct`, `narrative`) + 3 kartu proposal (`PRICE_ADJUST`, `BUNDLING`, `SUPPLIER_NEGOTIATION`). |
| `/api/alerts/{id}/dismiss` | `POST` | `InsightsPage` (6) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Tutup alert (`DISMISSED`), tangani `409`. |
| `/api/alerts/{id}/proposals/{pid}/approve` | `POST` | `InsightsPage` (6) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Approve/override (`supplier_discount_pct` / `override_payload` **wajib string desimal, bukan float JSON!**), lalu tampilkan `draft_message` WA siap salin hasil `drafting_agent` (tanpa auto-kirim WA). |
| `/api/alerts/{id}/proposals/{pid}/reject` | `POST` | `InsightsPage` (6) — `<LegacyPage>` | Tidak ada | **Belum Ada** | Tolak satu proposal, tangani `409`. |
| `/api/copilot/chat` | `GET`, `POST` | `CopilotPage` (5) — `<LegacyPage>` | `localStorage` (`KEYS.chats`) | **Mock / Gap** | Ganti `answer()` lokal dengan backend read-only AI Copilot (`tools_used`, riwayat dari DB); tangani **`429 Retry-After`** & batas 2000 karakter. |
| `/api/audit-logs` | `GET` | *Belum ada* (Audit Trail / Settings) | Tidak ada | **Belum Ada** | Tabel append-only jejak `AGENT` / `HUMAN` / `SYSTEM` dengan filter `entity_type`, `entity_id`, `limit`. |
| `/api/events/stream` | `GET` | Global Shell (`AppShell.jsx`) | Tidak ada | **Belum Ada** | **Wajib `fetch` streaming dengan header `Authorization: Bearer <jwt>`** (bukan `EventSource` / query string!), auto-reconnect + backoff, invalidasi cache `documents`, `staging`, `alerts` (termasuk `margin_alert_narrative_ready`), `dashboard`. |

**Ringkasan Cakupan:** **29 path / 37 operasi HTTP** terpetakan. **0 endpoint** yang sudah tersambung ke backend live; **4 domain** (`business`, `ingredients`, `menus`, `transactions`) baru punya repository `localStorage`.

---

## 6. Usulan Urutan Kerja Tahap 2–4

### Tahap 2 — Fondasi Auth, API Client, SSE & Migrasi SQL (Selesai)
1. **Keputusan tim soal SQL:** `0002_triggers.sql`, `0003_rls.sql`, dan `0004_storage.sql` **dilewati & tidak diubah dulu** sampai sinkronisasi bersama tim sebelum uji live (`0001_init.sql` & `0001_init_schema.sql` tidak diubah).
2. **Konfigurasi env frontend:** `.env.example` dibuat di root (`VITE_API_URL=http://localhost:8080`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`; tanpa secret backend).
3. **API Layer & Utilitas Uang String (`src/api/`):**
   - `client.js`: `Authorization: Bearer <jwt>`, error JSON `AppError`, penanganan `401`, `409`, dan `429` (`Retry-After`).
   - `sse.js`: `fetch` + `ReadableStream` parser SSE (`event:`, `data:`, komentar `: keep-alive`), header `Authorization: Bearer`, `AbortController`, reconnect terukur.
   - `money.js`: formatter & parser Rupiah/persen murni berbasis **string desimal** (0 perhitungan float).
   - `supabase.js`: Auth client saja (tanpa query DB langsung).
   - `authApi.js`: `/api/auth/me`, `/api/onboarding`, `/api/profile`.
4. **Auth, Onboarding & Profil:** `@supabase/supabase-js` terpasang; `LoginPage` (Login/Register + fallback mode demo offline bila `.env.local` belum diisi), `OnboardingPage` (`POST /api/onboarding`), serta `AccountPage`, `BusinessProfilePage`, dan `SettingsPage` sudah dimigrasikan ke React asli (`GET/PATCH /api/profile` + ganti password via Supabase Auth + indikator status SSE).

*Kriteria selesai Tahap 2:* User bisa login Supabase Auth, menyelesaikan onboarding, melihat/mengedit profil & rule settings dari PostgreSQL, dan koneksi SSE terhubung dengan header `Authorization: Bearer` (token di query string tetap ditolak `401`).

### Catatan Read-Only untuk Tahap 3 — Input Transaksi/Penjualan Manual (`PENDING_REVIEW`)
Hasil pengecekan terhadap `backend/migrations/0001_init.sql` dan `backend/src/features/ledger/repository.rs`:
- **`staging_transactions.document_id`:** **`NOT NULL`** (`UUID NOT NULL REFERENCES raw_documents(id) ON DELETE CASCADE`, baris `141`).
- **`raw_documents.source_type`:** memiliki constraint **`CHECK (source_type IN ('receipt_photo', 'chat_screenshot', 'csv_mutation'))`** (baris `112`). Tidak ada nilai `'manual_entry'` saat ini.
- **`category` yang diharapkan backend ledger (`backend/src/features/ledger/repository.rs:71-73`):**
  - **Pemasukan (penjualan):** ditentukan murni dari **tanda `total_amount > 0`**, bukan dari nama kategori. Nilai kategori bebas non-kosong (mis. `"Penjualan"`, `"QRIS"`, `"GoFood"`, `"GrabFood"`, `"Lainnya"`).
  - **Pengeluaran:** ditentukan dari **`total_amount < 0`**.
  - **`hpp_kas`:** khusus `total_amount < 0 AND LOWER(TRIM(category)) IN ('bahan baku', 'kemasan')`.
- **Opsi Implementasi Tahap 3 (wajib tetap melewati `PENDING_REVIEW`, jangan langsung ke `ledger_entries`):**
  1. **Opsi A (Tanpa ubah skema — kurang disarankan lewat upload CSV langsung):** Jika frontend membentuk CSV 1 baris lalu mengirim ke `POST /api/documents/upload`, **baris CSV yang bersih otomatis `AUTO_APPROVED`** di `process_csv_upload`, sehingga tidak tertahan di `PENDING_REVIEW`. Opsi tanpa ubah skema hanya aman bila ditambah endpoint backend baru (mis. `POST /api/staging/manual`) yang membuat `raw_documents` (`source_type = 'csv_mutation'`) + baris `staging_transactions` berstatus paksa `PENDING_REVIEW`.
  2. **Opsi B (Direkomendasikan — migrasi baru + endpoint khusus):** Tambahkan migrasi baru (mis. `0005_manual_source_type.sql`) yang memperluas CHECK `raw_documents.source_type` dengan `'manual_entry'` (atau menjadikan `staging_transactions.document_id` nullable bila disepakati tim), lalu buat endpoint `POST /api/staging/manual` yang menyimpan input manual ke `staging_transactions` dengan `review_status = 'PENDING_REVIEW'` dan tetap menjalankan `evaluate_staging_rules` (`PRICE_SPIKE`, `DUPLICATE`, `MISSING_REQUIRED_FIELD`).

### Tahap 3A — Master Data, Dashboard & Laporan Keuangan (Selesai — Murni Frontend)
1. **API modules baru (`src/api/`):**
   - `masterDataApi.js`: seluruh operasi `/api/ingredients`, `/api/menus`, dan `PUT /api/menus/{id}/recipes` (payload string desimal + validasi satuan kompatibel & anti-duplikat).
   - `ledgerApi.js`: `GET /api/dashboard/summary`, `GET /api/reports/pnl?from&to`, dan helper `GET /api/ledger` (untuk Tahap 3B).
2. **UI React asli (sibling `#main`, fallback `LegacyPage` saat mode offline):**
   - `FoodCostPage.jsx`: CRUD bahan baku (`avg_unit_cost` *Weighted Average* read-only) + soft-delete.
   - `MenuPage.jsx`: CRUD menu (`price_offline`/`price_online`/`online_commission_pct`/`target_margin_pct`), editor resep atomik (`PUT /api/menus/{id}/recipes`), serta tampilan `hpp_menu`/margin dari server (nilai `null` → `"Resep belum lengkap"`).
   - `DashboardPage.jsx`: `GET /api/dashboard/summary` dengan pemisahan label **`HPP Kas` (`hpp_kas`)** vs **`HPP Menu` (`hpp_menu`)** + auto-refresh SSE.
   - `ReportsPage.jsx`: `GET /api/reports/pnl?from&to` (default bulan berjalan), toggle `assume_hpp` via `PATCH /api/profile` + re-fetch server, perbandingan periode & `trend_status` dari server.
3. **Unit test baru:** `tests/masterDataLedgerApi.test.js`.

### Tahap 3B — Upload Dokumen, Input Manual (`PENDING_REVIEW`), Antrean Review & Ledger (Selesai)
1. **Backend & Migrasi (Opsi B — wajib dijalankan sebelum uji live):**
   - Migrasi idempotent baru: `backend/migrations/0005_manual_entry.sql` & `supabase/migrations/0005_manual_entry.sql` memperluas constraint CHECK `raw_documents.source_type` untuk menerima `'manual_entry'` (selain `'receipt_photo'`, `'chat_screenshot'`, `'csv_mutation'`).
   - Endpoint baru **`POST /api/staging/manual`** (JWT required, scoped `business_id`): menerima `amount > 0` string desimal + `direction` (`INCOME`/`EXPENSE`), memberi tanda `+`/`-` di Rust, membuat jangkar `raw_documents` (`source_type = 'manual_entry'`), menjalankan `evaluate_staging_rules`, memaksa `review_status = 'PENDING_REVIEW'`, menulis `audit_logs`, dan mem-publish SSE `document_status`.
   - Guard defensif pada `POST /api/documents/{id}/retry` agar mengembalikan `409 Conflict` bila dipanggil pada `manual_entry`.
2. **Frontend API & UI:**
   - `src/api/documentsApi.js` (upload `FormData` tanpa memaksa `application/json`, tangani `202` & `429 Retry-After`, `retryDocument`).
   - `src/api/stagingApi.js` (`listStaging`, `getStaging`, `approveStaging`, `rejectStaging`, `createManualStaging`).
   - `TransactionsPage.jsx` dimigrasikan ke React asli dengan 4 tab: **Upload Bukti (AI & CSV)**, **Input Manual**, **Antrean Review (`PENDING_REVIEW`)** + koreksi field/approve/reject/`409`, dan **Buku Besar (Read-Only)** + sinkronisasi SSE.
   - Unit test baru: `tests/documentsStagingApi.test.js` + unit test Rust di `review::service` dan `intake::service`.

*Syarat sebelum uji live input manual:* Jalankan `0005_manual_entry.sql` di database Supabase bersama (aman & idempotent; **jangan** jalankan `0002_triggers.sql` atau `0003_rls.sql` tanpa persetujuan tim).

### Tahap 3C — Margin Alerts, Proposal & Draf WA, AI Co-Pilot Chat, Audit Logs & Konsistensi 10/10 Halaman (Selesai — Murni Frontend)
1. **API modules baru (`src/api/`):**
   - `alertsApi.js`: `listAlerts`, `getAlert`, `dismissAlert`, `approveProposal` (validasi anti-float `override_payload` & diskon `[0, 100)` sebagai string desimal), `rejectProposal`, serta helper tautan manual `buildManualWaUrl`.
   - `copilotApi.js`: `listMessages` (`GET /api/copilot/chat?limit=...`, kronologis) dan `sendMessage` (`POST /api/copilot/chat`, maks. 2000 karakter, tangani `429 Retry-After`).
   - `auditApi.js`: `listAuditLogs` (`GET /api/audit-logs?entity_type=&entity_id=&limit=`).
2. **UI React asli (sibling `#main`, fallback `<LegacyPage>` saat mode offline):**
   - `InsightsPage.jsx`: daftar `margin_alerts` + 3 proposal (`PRICE_ADJUST`, `BUNDLING`, `SUPPLIER_NEGOTIATION`), override diskon string, konfirmasi Setujui/Tolak/Dismiss, tampilkan narasi async `analyst_agent` & draf WA siap salin (opsional tautan manual `wa.me` setelah disetujui, tanpa auto-kirim), tangani `409`/`429 Retry-After`, serta sinkron badge sidebar `unread` & SSE (`margin_alert_created`, `margin_alert_narrative_ready`, `margin_alert_dismissed`, `proposal_executed`).
   - `CopilotPage.jsx`: antarmuka chat AI Co-Pilot read-only dengan riwayat dari DB, badge `tools_used`, teks aman tanpa `dangerouslySetInnerHTML`, loading/empty state, serta hitung mundur `Retry-After` saat `429`.
   - `SettingsPage.jsx`: tambah tab **Audit Logs (Read-Only)** tanpa mengubah `navigation.js` (filter `entity_type`, `entity_id`, `limit` + inspeksi snapshot JSON `before_state`/`after_state`).
   - `DashboardPage.jsx`: tambah listener SSE `margin_alert_dismissed` agar `open_margin_alerts_count` selalu sinkron.
3. **Catatan Gap Backend Minor (tidak diubah di Tahap 3C):**
   - `GET /api/audit-logs` belum memiliki query param `actor_type` (saat ini hanya `entity_type`, `entity_id`, `limit`).
   - `MarginAlertDetailDto` tidak menyertakan `supplier_wa` secara langsung (frontend sementara mengambilnya dari `GET /api/ingredients` bila `target_ingredient_id` tersedia pada proposal `SUPPLIER_NEGOTIATION`).
   - `GET /api/copilot/chat` tersedia (tidak ada endpoint hapus/reset riwayat chat — append-only).
4. **Status Konsistensi 10/10 Halaman Saat `authenticated` (`src/app/AppShell.jsx`):**
   - **ALWAYS_REACT_PAGES (3):** `SettingsPage` (7, + Audit Logs), `BusinessProfilePage` (8), `AccountPage` (9).
   - **LIVE_REACT_PAGES (7):** `DashboardPage` (0), `TransactionsPage` (1), `MenuPage` (2), `FoodCostPage` (3), `ReportsPage` (4), `CopilotPage` (5), `InsightsPage` (6).
   - **Total:** **10/10 halaman** menggunakan komponen React asli terhubung ke backend API (**30 path / 38 operasi HTTP** termasuk `POST /api/staging/manual`), dengan fallback `<LegacyPage>` tetap utuh saat mode demo offline.
5. **Unit test baru:** `tests/alertsCopilotAuditApi.test.js`.

### Tahap 4 — Checklist Uji Live E2E & Cleanup
Sebelum uji live bersama tim:
- [ ] **Database Supabase:**
  - Pastikan `supabase/migrations/0001_init_schema.sql` sudah terpasang (identik dengan `backend/migrations/0001_init.sql`).
  - Jalankan **`supabase/migrations/0005_manual_entry.sql`** (idempotent; memperluas `raw_documents.source_type` untuk `'manual_entry'`).
  - **Jangan** jalankan `0002_triggers.sql` atau `0003_rls.sql`.
- [ ] **Storage Bucket Privat:**
  - Pastikan bucket privat **`transaction-documents`** (`public = false`, batas 5 MB, MIME `image/jpeg`, `image/png`, `image/webp`, `text/csv`) tersedia.
  - Pada `0004_storage.sql`, pastikan policy memakai fungsi **`public.current_business_id()`** (dari `0001`), bukan `current_user_business_id()`.
  - Waspadai error `401`/`403` saat backend upload bila `SUPABASE_SERVICE_ROLE_KEY` berformat `sb_secret_...`.
- [ ] **Environment & Server:**
  - Backend `backend/.env`: pastikan `SUPABASE_STORAGE_BUCKET=transaction-documents`, `CORS_ALLOWED_ORIGINS=http://localhost:5173`, `LLM_MODEL=gemini-3.5-flash`, dan `LLM_API_KEY` valid (jangan commit `.env`).
  - Frontend `.env.local` (salin dari `.env.example`): isi `VITE_API_URL=http://localhost:8080`, `VITE_SUPABASE_URL`, dan `VITE_SUPABASE_ANON_KEY` (dilarang menaruh secret backend).
  - Jalankan backend (`cargo run`) lalu frontend (`npm run dev`).
- [ ] **Skenario Uji Live Manual (Gunakan 2 Akun Uji Khusus — Tenant A & Tenant B):**
  - [ ] Login / Register Supabase Auth & Onboarding Tenant A + Tenant B.
  - [ ] Cek `GET /api/events/stream` di Network DevTools memakai header `Authorization: Bearer` (bukan query string), dan event Tenant A tidak bocor ke Tenant B.
  - [ ] Seed bahan baku (`AYM-01`, `BRS-01`), menu, dan resep atomik; verifikasi `avg_unit_cost` read-only & `hpp_menu`.
  - [ ] **Skenario 1 (LLM):** Upload foto nota kenaikan harga > 30% -> cek flag `PRICE_SPIKE` di Antrean Review -> Approve -> cek `margin_alerts` terbuka, narasi async `analyst_agent` masuk via SSE, setujui 1 proposal + override diskon string -> salin draf WA manual.
  - [ ] **Skenario 2 (LLM):** Upload screenshot chat -> tertahan di `PENDING_REVIEW` (Buku Besar tidak bertambah).
  - [ ] **Skenario 3 (CSV + Storage):** Upload `backend/tests/demo_fixtures/mutasi_qris_ojol_valid.csv` + upload ulang file sama (`DUPLICATE` tanpa error unique) + double-approve -> `409 Conflict`.
  - [ ] **Input Manual:** Submit Pemasukan & Pengeluaran lewat tab Input Manual -> masuk `PENDING_REVIEW` (tidak langsung ke Buku Besar) -> Approve -> muncul di Ledger & Dashboard (`hpp_kas` terpisah dari `hpp_menu`).
  - [ ] **AI Co-Pilot Chat:** `GET`/`POST /api/copilot/chat`, verifikasi badge `tools_used` read-only dan uji `429 Retry-After` (set `LLM_RATE_LIMIT_PER_MINUTE=1` sementara saat restart).
  - [ ] **Audit Logs & P&L:** Cek `Settings -> Audit Logs` (`HUMAN`/`AGENT`/`SYSTEM`) & `Reports` (`from`/`to`, toggle `assume_hpp`).
- [ ] **Cleanup (setelah E2E lulus & disetujui tim):**
  - Pensiunkan `src/legacy/`, `localStorageAdapter.js`, dan sesuaikan test suite parity legacy.
