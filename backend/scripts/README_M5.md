# Panduan Uji Manual Milestone 5 (M5 — Golden Demo)

Panduan ini disusun untuk memverifikasi backend Rust **AI Financial Copilot UMKM** secara end-to-end tanpa menyentuh `backend/docs/` (read-only) maupun data tim lain di database Supabase bersama.

> **Keamanan & Database Bersama**
> - Gunakan **akun uji khusus** (mis. `demo-a@...` dan `demo-b@...` di Supabase Auth).
> - **Jangan** reset, drop, atau menghapus data bisnis lain di database Supabase bersama.
> - **Jangan** pernah menaruh JWT, `LLM_API_KEY`, password database, atau isi `backend/.env` ke dalam skrip, fixture, maupun dokumentasi.

## 0. Persiapan Environment & Health Check

Pastikan server aktif (`http://localhost:8080`) dan simpan JWT uji hanya di variabel sesi shell sementara:

```powershell
$BASE = "http://localhost:8080"
$env:TEST_JWT = "<JWT_AKUN_UJI_A>"
# Opsional untuk uji isolasi lintas tenant:
$env:SECOND_JWT = "<JWT_AKUN_UJI_B>"
```

Cek health & readiness (tanpa JWT):

```powershell
Invoke-RestMethod "$BASE/health"   # {"status":"ok"}
Invoke-RestMethod "$BASE/ready"    # {"status":"ready"}
```

Jalankan smoke test otomatis (deterministik dulu):

```powershell
cd C:\gdgoc\ai-financial-copilot\backend
.\scripts\verify_m5.ps1 -BaseUrl $BASE -Jwt $env:TEST_JWT -SecondJwt $env:SECOND_JWT
```

Untuk sekaligus menjalankan uji LLM live:

```powershell
.\scripts\verify_m5.ps1 -BaseUrl $BASE -Jwt $env:TEST_JWT -SecondJwt $env:SECOND_JWT `
  -IncludeLlm -ReceiptImagePath "C:\path\nota_kenaikan.jpg" -ChatImagePath "C:\path\chat_pesanan.png"
```

---

## 1. Onboarding Akun Uji & Seed Master Data

Gunakan akun uji khusus untuk `POST /api/onboarding`:

```powershell
$H = @{ Authorization = "Bearer $env:TEST_JWT"; "Content-Type" = "application/json" }

Invoke-RestMethod -Method POST -Uri "$BASE/api/onboarding" -Headers $H -Body (@{
  business_name   = "Warung Demo M5"
  full_name       = "Owner Uji M5"
  opening_balance = "1000000.00"
  settings = @{
    assume_hpp                = $true
    food_cost_low_pct         = "35"
    food_cost_high_pct        = "45"
    price_spike_threshold_pct = "30"
    confidence_threshold      = "0.85"
    margin_drop_alert_pp      = "5"
  }
} | ConvertTo-Json -Depth 5)
```

Seed **bahan baku** (`AYM-01`, `BRS-01`), **menu**, dan **resep**:

```powershell
$ayam = Invoke-RestMethod -Method POST -Uri "$BASE/api/ingredients" -Headers $H -Body (@{
  code          = "AYM-01"
  name          = "Ayam Fillet"
  base_unit     = "kilogram"
  pack_qty      = "1.000"
  pack_price    = "30000.00"
  supplier_name = "Supplier Ayam Jaya"
  supplier_wa   = "6281200000001"
} | ConvertTo-Json)

$beras = Invoke-RestMethod -Method POST -Uri "$BASE/api/ingredients" -Headers $H -Body (@{
  code          = "BRS-01"
  name          = "Beras Ramos"
  base_unit     = "kilogram"
  pack_qty      = "5.000"
  pack_price    = "75000.00"
  supplier_name = "Toko Beras Makmur"
} | ConvertTo-Json)

$menu = Invoke-RestMethod -Method POST -Uri "$BASE/api/menus" -Headers $H -Body (@{
  name                  = "Ayam Geprek Spesial"
  price_offline         = "25000.00"
  price_online          = "32000.00"
  online_commission_pct = "20.00"
  target_margin_pct     = "50.00"
} | ConvertTo-Json)

Invoke-RestMethod -Method PUT -Uri "$BASE/api/menus/$($menu.id)/recipes" -Headers $H -Body (@{
  ingredients = @(
    @{ ingredient_id = $ayam.id;  qty_required = "0.250"; recipe_unit = "kilogram" },
    @{ ingredient_id = $beras.id; qty_required = "0.150"; recipe_unit = "kilogram" }
  )
} | ConvertTo-Json -Depth 5)
```

Kondisi awal: `avg_unit_cost` ayam = `30000.0000`/kg, beras = `15000.0000`/kg, HPP menu awal = `9750.00`/porsi.

---

## 2. Skenario 1 (LLM) — Nota Pembelian Kenaikan Harga > 30%

1. Siapkan foto nota (`JPG`/`PNG`/`WebP`) pembelian `Ayam Fillet` (`AYM-01`) dengan kenaikan harga > 30% (mis. `10 kg` @ `Rp48.000` = `Rp480.000`, naik **+60%** dari `avg_unit_cost` `Rp30.000`).
2. Upload dengan `source_type=receipt_photo`:
   ```powershell
   curl.exe -X POST "$BASE/api/documents/upload" `
     -H "Authorization: Bearer $env:TEST_JWT" `
     -F "source_type=receipt_photo" `
     -F "file=@C:\path\nota_kenaikan.jpg;type=image/jpeg"
   ```
3. Poll `GET /api/documents/{document_id}` sampai `pipeline_status` menjadi `PENDING_REVIEW` (atau `EXTRACTION_FAILED` jika gagal — dapat dicoba ulang via `POST /api/documents/{id}/retry`).
4. Cek `GET /api/staging?document_id={document_id}`:
   - Pastikan `review_status` adalah `PENDING_REVIEW` (tidak langsung masuk `ledger_entries`).
   - Pastikan `flag_reasons` memuat **`PRICE_SPIKE`** (catatan: bila `ingredient_code` tidak terdeteksi oleh LLM, `PRICE_SPIKE` tidak muncul sampai `ingredient_id` dipilih saat review/approve).
   - Cek `field_confidences` (`LOW_CONFIDENCE` bila < `0.85`) dan `extracted_payload.arithmetic_mismatch` (`true` memicu `LOW_CONFIDENCE`).
5. Approve baris staging:
   ```powershell
   Invoke-RestMethod -Method POST -Uri "$BASE/api/staging/<STAGING_ID>/approve" -Headers $H -Body (@{
     ingredient_id   = $ayam.id
     resolution_note = "Verifikasi kenaikan harga ayam"
   } | ConvertTo-Json)
   ```
6. Verifikasi hasil deterministik & async agent:
   - `updated_avg_unit_cost` berubah sesuai rumus *Weighted Average*.
   - `margin_alert_ids` terisi karena penurunan margin `>= 5 pp`.
   - `GET /api/alerts?status=OPEN` menampilkan alert beserta **3 `action_proposals`** (`PRICE_ADJUST`, `BUNDLING`, `SUPPLIER_NEGOTIATION`) dan narasi Bahasa Indonesia hasil **`analyst_agent`** (muncul async beberapa detik setelah commit).
   - Approve salah satu proposal via `POST /api/alerts/{alert_id}/proposals/{proposal_id}/approve` -> cek `proposal.draft_message` berisi draf WhatsApp siap salin hasil **`drafting_agent`** (tidak pernah mengirim WA otomatis).

---

## 3. Skenario 2 (LLM) — Screenshot Chat Pesanan

1. Catat jumlah `GET /api/ledger` saat ini.
2. Upload screenshot chat (`source_type=chat_screenshot`):
   ```powershell
   curl.exe -X POST "$BASE/api/documents/upload" `
     -H "Authorization: Bearer $env:TEST_JWT" `
     -F "source_type=chat_screenshot" `
     -F "file=@C:\path\chat_pesanan.png;type=image/png"
   ```
3. Poll `GET /api/documents/{document_id}` sampai `PENDING_REVIEW`.
4. Verifikasi:
   - Baris hasil ekstraksi muncul di `GET /api/staging?document_id={document_id}` dengan `review_status = PENDING_REVIEW`.
   - Jumlah baris `GET /api/ledger` **tidak bertambah** sebelum human approval.

---

## 4. Skenario 3 (Deterministik + Storage) — CSV Mutasi, Duplikat & Double-Approve

Fixture tersedia di `backend/tests/demo_fixtures/`:
- `mutasi_qris_ojol_valid.csv` (QRIS + GoFood + GrabFood + pembelian `AYM-01`/`BRS-01` + listrik).
- `mutasi_qris_ojol_duplicate.csv` (duplikat lintas file dan duplikat baris intra-file).

> **Peringatan Storage:** Upload dikirim ke bucket privat Supabase (`SUPABASE_STORAGE_BUCKET`, default `documents`). Bila muncul `502 STORAGE_UPLOAD_FAILED` atau log backend menampilkan `401`/`403`, periksa format `SUPABASE_SERVICE_ROLE_KEY` (waspadai incompatibility key berformat `sb_secret_...` pada endpoint Storage legacy) serta pastikan bucket privat `documents` sudah dibuat di project Supabase.

Langkah manual (juga dicakup otomatis oleh `verify_m5.ps1`):
1. Upload `mutasi_qris_ojol_valid.csv` dengan `source_type=csv_mutation`. Baris bersih otomatis `AUTO_APPROVED` dan masuk `ledger_entries`.
2. Upload ulang **file yang sama** -> pastikan HTTP `202` tanpa error unique pada `raw_documents.checksum_sha256`, dan baris duplikat ditandai `DUPLICATE` di `flag_reasons` (`PENDING_REVIEW`).
3. Upload `mutasi_qris_ojol_duplicate.csv` -> verifikasi baris duplikat intra-file ditandai `DUPLICATE`.
4. Ambil satu `<STAGING_ID>` berstatus `PENDING_REVIEW`:
   - `POST /api/staging/<STAGING_ID>/approve` pertama -> `200 OK`.
   - `POST /api/staging/<STAGING_ID>/approve` kedua -> **`409 Conflict`** (`REVIEW_ALREADY_APPROVED`).

---

## 5. Verifikasi Copilot Chat, Dashboard, P&L, Audit Log & SSE

1. **Riwayat Chat (non-LLM):** `GET /api/copilot/chat?limit=20` -> `200 OK`.
2. **Tanya Copilot (LLM, baca-saja):**
   - Catat jumlah `GET /api/ledger`.
   - `POST /api/copilot/chat` dengan `{"message":"Ringkas total kas masuk dan kas keluar bisnis saya saat ini."}`.
   - Pastikan mengembalikan jawaban Bahasa Indonesia dan `tools_used` hanya berisi tool baca-saja; jumlah `GET /api/ledger` tidak berubah.
3. **Dashboard Summary:** `GET /api/dashboard/summary`
   - Bandingkan `cash_pnl_all_time.hpp_kas` (berbasis kas) dengan `menu_hpp_summaries[].hpp_menu` (berbasis resep). Keduanya harus terpisah secara eksplisit.
4. **Laporan P&L:** `GET /api/reports/pnl?from=2026-12-01&to=2026-12-31` -> cek `current`, `previous`, dan `comparison`.
5. **Audit Logs:** `GET /api/audit-logs?limit=50` -> cek jejak `SYSTEM`, `HUMAN`, dan `AGENT` (append-only).
6. **Isolasi SSE (Header `Authorization: Bearer`, BUKAN query string):**
   ```powershell
   # Terminal 1 (Tenant B)
   curl.exe -N "$BASE/api/events/stream" -H "Authorization: Bearer $env:SECOND_JWT" -H "Accept: text/event-stream"
   ```
   - Saat Tenant A mengunggah dokumen atau melakukan approve, **Terminal 1 (Tenant B)** hanya boleh menerima `: keep-alive` dan **tidak pernah** menerima event milik Tenant A.
   - Uji akses tanpa header `Authorization` (atau taruh token di query string) harus mengembalikan `401 Unauthorized`.

---

## 6. Pembatasan Kuota & Rate Limit LLM (`429 Too Many Requests`)

Variabel env opsional (lihat `backend/.env.example`, **server tetap berjalan dengan nilai default aman bila tidak diisi di `.env`**):

| Variabel Env | Default | Keterangan |
|---|---|---|
| `LLM_RATE_LIMIT_PER_MINUTE` | `10` | Maksimal panggilan LLM per menit per `business_id` (sliding window 60 detik). |
| `LLM_DAILY_QUOTA_PER_BUSINESS` | `50` | Maksimal panggilan LLM per hari UTC per `business_id`. |
| `LLM_GLOBAL_DAILY_QUOTA` | `200` | Maksimal panggilan LLM per hari UTC gabungan seluruh bisnis (`0` = nonaktif). |
| `LLM_MAX_OUTPUT_TOKENS` | `4096` | Batas default `generationConfig.maxOutputTokens` (`max_tokens` untuk OpenAI-compatible); `0` = tidak dikirim. |

> **Catatan Batasan *In-Memory***
> State limiter disimpan di memori proses server (*thread-safe*). Seluruh hitungan akan **reset saat server di-restart**, dan kuota tidak dibagi antar replika bila dijalankan multi-instance. Desain ini sengaja dipilih agar tidak mengubah skema database Supabase bersama dan sudah memadai untuk deployment single-instance lomba/demo.

### Cara Menguji `429 Too Many Requests`
1. Restart server sementara dengan batas kecil (tanpa mengubah secret di `.env`), mis.:
   ```powershell
   $env:LLM_RATE_LIMIT_PER_MINUTE = "1"
   cargo run
   ```
   *(Catatan: 1 request `POST /api/copilot/chat` dapat memakai 1–3 unit kuota bila LLM memanggil tool baca-saja.)*
2. Kirim 2 permintaan LLM berturut-turut (`POST /api/copilot/chat` atau upload gambar `receipt_photo` / `chat_screenshot`):
   - Permintaan melewati batas mengembalikan **`429 Too Many Requests`**, header **`Retry-After`**, dan JSON konsisten:
     ```json
     { "error_code": "LLM_RATE_LIMIT_EXCEEDED", "message": "Terlalu banyak permintaan AI ...", "request_id": "req_..." }
     ```
   - Upload `csv_mutation` **tidak** terpengaruh dan tetap mengembalikan `202 Accepted`.
   - Untuk tugas latar (`analyst_agent` dan `drafting_agent`), saat kuota habis transaksi `approve` utama **tetap berhasil** (`200 OK`) dan sistem mencatat `WARN` di log lalu memakai narasi/draf deterministik cadangan.
3. Kembalikan `$env:LLM_RATE_LIMIT_PER_MINUTE` (atau hapus override sesi) setelah selesai.
4. Cek log server: saat respons Gemini memuat `usageMetadata`, backend mencatat `tracing::info!` berisi integer `input_tokens`, `output_tokens`, dan `total_tokens` tanpa pernah mencetak prompt, gambar, maupun secret.
