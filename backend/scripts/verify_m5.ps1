<#
.SYNOPSIS
    Smoke test Milestone 5 (M5) untuk backend AI Financial Copilot UMKM.
.DESCRIPTION
    Menjalankan verifikasi deterministik (default) dan opsional uji LLM (-IncludeLlm).
    Tidak menyimpan secret/JWT secara hardcoded — berikan lewat parameter atau env var
    (TEST_JWT dan opsional SECOND_JWT).
.EXAMPLE
    .\scripts\verify_m5.ps1 -BaseUrl http://localhost:8080 -Jwt $env:TEST_JWT
.EXAMPLE
    .\scripts\verify_m5.ps1 -BaseUrl http://localhost:8080 -Jwt $env:TEST_JWT -SecondJwt $env:SECOND_JWT -IncludeLlm -ReceiptImagePath .\nota.jpg -ChatImagePath .\chat.png
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = "http://localhost:8080",
    [string]$Jwt = $env:TEST_JWT,
    [string]$SecondJwt = $env:SECOND_JWT,
    [string]$FixtureDir = "",
    [string]$ReceiptImagePath = "",
    [string]$ChatImagePath = "",
    [switch]$IncludeLlm,
    [switch]$SkipDoubleApproveTest,
    [int]$PollTimeoutSecs = 60
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Net.Http

$BaseUrl = $BaseUrl.TrimEnd("/")
if ([string]::IsNullOrWhiteSpace($FixtureDir)) {
    $FixtureDir = Join-Path $PSScriptRoot "..\tests\demo_fixtures"
}
$FixtureDir = [System.IO.Path]::GetFullPath($FixtureDir)

$script:Results = New-Object System.Collections.Generic.List[object]

function Record-Result {
    param(
        [string]$Check,
        [ValidateSet("PASS", "FAIL", "SKIP")]
        [string]$Status,
        [string]$Detail
    )
    $script:Results.Add([pscustomobject]@{
        Check  = $Check
        Status = $Status
        Detail = $Detail
    })
    $color = switch ($Status) {
        "PASS" { "Green" }
        "FAIL" { "Red" }
        "SKIP" { "Yellow" }
    }
    Write-Host ("[{0}] {1} - {2}" -f $Status, $Check, $Detail) -ForegroundColor $color
}

function New-AuthHeaders {
    param([string]$Token)
    return @{
        "Authorization" = "Bearer $Token"
        "Accept"        = "application/json"
    }
}

function Invoke-ApiJson {
    param(
        [string]$Method,
        [string]$Path,
        [string]$Token = "",
        [object]$Body = $null
    )
    $url = "$BaseUrl$Path"
    $headers = @{}
    if (-not [string]::IsNullOrWhiteSpace($Token)) {
        $headers = New-AuthHeaders -Token $Token
    }
    $params = @{
        Method  = $Method
        Uri     = $url
        Headers = $headers
        TimeoutSec = 60
    }
    if ($null -ne $Body) {
        $params["ContentType"] = "application/json; charset=utf-8"
        $params["Body"] = ($Body | ConvertTo-Json -Depth 10)
    }

    try {
        $resp = Invoke-WebRequest @params -UseBasicParsing
        $parsed = $null
        if (-not [string]::IsNullOrWhiteSpace($resp.Content)) {
            $parsed = $resp.Content | ConvertFrom-Json
        }
        return [pscustomobject]@{
            StatusCode = [int]$resp.StatusCode
            Body       = $parsed
            RawBody    = $resp.Content
            Headers    = $resp.Headers
        }
    } catch {
        $statusCode = 0
        $raw = ""
        $headersOut = $null
        if ($null -ne $_.Exception.Response) {
            $httpResp = $_.Exception.Response
            $statusCode = [int]$httpResp.StatusCode
            $headersOut = $httpResp.Headers
            $stream = $httpResp.GetResponseStream()
            if ($null -ne $stream) {
                $reader = New-Object System.IO.StreamReader($stream)
                $raw = $reader.ReadToEnd()
                $reader.Dispose()
            }
        } else {
            $raw = $_.Exception.Message
        }
        $parsed = $null
        if ($raw -and ($raw.TrimStart().StartsWith("{") -or $raw.TrimStart().StartsWith("["))) {
            try { $parsed = $raw | ConvertFrom-Json } catch {}
        }
        return [pscustomobject]@{
            StatusCode = $statusCode
            Body       = $parsed
            RawBody    = $raw
            Headers    = $headersOut
        }
    }
}

function Invoke-MultipartUpload {
    param(
        [string]$Path,
        [string]$Token,
        [string]$SourceType,
        [string]$FilePath,
        [string]$ContentType
    )
    $client = New-Object System.Net.Http.HttpClient
    $client.Timeout = [TimeSpan]::FromSeconds(60)
    $client.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $Token)
    $client.DefaultRequestHeaders.Accept.Add((New-Object System.Net.Http.Headers.MediaTypeWithQualityHeaderValue("application/json")))

    $multipart = New-Object System.Net.Http.MultipartFormDataContent
    $sourceContent = New-Object System.Net.Http.StringContent($SourceType)
    $multipart.Add($sourceContent, "source_type")

    $bytes = [System.IO.File]::ReadAllBytes($FilePath)
    $fileContent = New-Object System.Net.Http.ByteArrayContent($bytes, 0, $bytes.Length)
    $fileContent.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse($ContentType)
    $fileName = [System.IO.Path]::GetFileName($FilePath)
    $multipart.Add($fileContent, "file", $fileName)

    try {
        $resp = $client.PostAsync("$BaseUrl$Path", $multipart).GetAwaiter().GetResult()
        $raw = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $parsed = $null
        if ($raw -and ($raw.TrimStart().StartsWith("{") -or $raw.TrimStart().StartsWith("["))) {
            try { $parsed = $raw | ConvertFrom-Json } catch {}
        }
        return [pscustomobject]@{
            StatusCode = [int]$resp.StatusCode
            Body       = $parsed
            RawBody    = $raw
            RetryAfter = if ($resp.Headers.Contains("Retry-After")) { ($resp.Headers.GetValues("Retry-After") | Select-Object -First 1) } else { $null }
        }
    } finally {
        $multipart.Dispose()
        $client.Dispose()
    }
}

function Test-SseHeaderAuth {
    param(
        [string]$Token,
        [int]$ReadTimeoutMs = 2000
    )
    $client = New-Object System.Net.Http.HttpClient
    $client.Timeout = [TimeSpan]::FromMilliseconds($ReadTimeoutMs)
    $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "$BaseUrl/api/events/stream")
    $req.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $Token)
    $req.Headers.Accept.Add((New-Object System.Net.Http.Headers.MediaTypeWithQualityHeaderValue("text/event-stream")))
    $resp = $null
    try {
        $resp = $client.SendAsync($req, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
        $ct = if ($null -ne $resp.Content.Headers.ContentType) { $resp.Content.Headers.ContentType.MediaType } else { "" }
        return [pscustomobject]@{
            StatusCode  = [int]$resp.StatusCode
            ContentType = $ct
        }
    } finally {
        if ($null -ne $resp) { $resp.Dispose() }
        $req.Dispose()
        $client.Dispose()
    }
}

function Wait-DocumentSettled {
    param(
        [string]$Token,
        [string]$DocumentId,
        [int]$TimeoutSecs
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSecs)
    while ((Get-Date) -lt $deadline) {
        $r = Invoke-ApiJson -Method "GET" -Path "/api/documents/$DocumentId" -Token $Token
        if ($r.StatusCode -eq 200 -and $null -ne $r.Body) {
            $st = [string]$r.Body.pipeline_status
            if ($st -in @("PENDING_REVIEW", "EXTRACTION_FAILED", "POSTED", "EXECUTED")) {
                return $r.Body
            }
        }
        Start-Sleep -Seconds 2
    }
    return $null
}

# 1. Public health & readiness checks (no JWT required)
$health = Invoke-ApiJson -Method "GET" -Path "/health"
if ($health.StatusCode -eq 200 -and $health.Body.status -eq "ok") {
    Record-Result -Check "GET /health" -Status "PASS" -Detail "HTTP 200 status=ok"
} else {
    Record-Result -Check "GET /health" -Status "FAIL" -Detail "HTTP $($health.StatusCode): $($health.RawBody)"
}

$ready = Invoke-ApiJson -Method "GET" -Path "/ready"
if ($ready.StatusCode -eq 200 -and $ready.Body.status -eq "ready") {
    Record-Result -Check "GET /ready" -Status "PASS" -Detail "HTTP 200 status=ready"
} else {
    Record-Result -Check "GET /ready" -Status "FAIL" -Detail "HTTP $($ready.StatusCode): $($ready.RawBody)"
}

if ([string]::IsNullOrWhiteSpace($Jwt)) {
    Record-Result -Check "Auth Checks" -Status "SKIP" -Detail "TEST_JWT/-Jwt belum diberikan; jalankan ulang dengan -Jwt untuk uji end-to-end."
    Write-Host ""
    Write-Host "Ringkasan:" -ForegroundColor Cyan
    $script:Results | Format-Table -AutoSize
    $failed = @($script:Results | Where-Object { $_.Status -eq "FAIL" }).Count
    if ($failed -gt 0) { exit 1 }
    exit 0
}

# 2. Auth profile check
$me = Invoke-ApiJson -Method "GET" -Path "/api/auth/me" -Token $Jwt
if ($me.StatusCode -eq 200) {
    Record-Result -Check "GET /api/auth/me" -Status "PASS" -Detail "business_id=$($me.Body.business.id)"
} else {
    Record-Result -Check "GET /api/auth/me" -Status "FAIL" -Detail "HTTP $($me.StatusCode): $($me.RawBody) (pastikan akun uji sudah POST /api/onboarding)"
    $script:Results | Format-Table -AutoSize
    exit 1
}

# 3. Scenario 3: CSV deterministic upload + re-upload idempotency/DUPLICATE + double-approve 409
$validCsv = Join-Path $FixtureDir "mutasi_qris_ojol_valid.csv"
$dupCsv   = Join-Path $FixtureDir "mutasi_qris_ojol_duplicate.csv"
$uploadedDocId = $null

if (-not (Test-Path $validCsv)) {
    Record-Result -Check "Scenario 3 (Fixture Valid CSV)" -Status "FAIL" -Detail "File tidak ditemukan: $validCsv"
} else {
    $up1 = Invoke-MultipartUpload -Path "/api/documents/upload" -Token $Jwt -SourceType "csv_mutation" -FilePath $validCsv -ContentType "text/csv"
    if ($up1.StatusCode -eq 202 -and $null -ne $up1.Body) {
        $uploadedDocId = [string]$up1.Body.document_id
        Record-Result -Check "Scenario 3 (CSV Upload #1)" -Status "PASS" -Detail "doc=$uploadedDocId checksum=$($up1.Body.checksum_sha256) status=$($up1.Body.pipeline_status) auto=$($up1.Body.auto_approved_count) pending=$($up1.Body.pending_review_count)"
    } else {
        $hint = if ($up1.RawBody -match "STORAGE_UPLOAD_FAILED" -or $up1.StatusCode -in @(401, 403, 502)) {
            " | Periksa SUPABASE_SERVICE_ROLE_KEY (waspadai 401/403 pada format sb_secret_...) dan keberadaan bucket privat 'documents'."
        } else { "" }
        Record-Result -Check "Scenario 3 (CSV Upload #1)" -Status "FAIL" -Detail "HTTP $($up1.StatusCode): $($up1.RawBody)$hint"
    }

    # Re-upload exact same file: checksum_sha256 must NOT fail unique constraint, rows flagged DUPLICATE.
    $up2 = Invoke-MultipartUpload -Path "/api/documents/upload" -Token $Jwt -SourceType "csv_mutation" -FilePath $validCsv -ContentType "text/csv"
    if ($up2.StatusCode -eq 202 -and $null -ne $up2.Body) {
        $dupDocId = [string]$up2.Body.document_id
        $stagingResp = Invoke-ApiJson -Method "GET" -Path "/api/staging?document_id=$dupDocId&limit=100" -Token $Jwt
        $dupFlagCount = 0
        $firstPendingId = $null
        if ($stagingResp.StatusCode -eq 200 -and $null -ne $stagingResp.Body) {
            foreach ($row in @($stagingResp.Body)) {
                if (@($row.flag_reasons) -contains "DUPLICATE") {
                    $dupFlagCount++
                }
                if ($null -eq $firstPendingId -and $row.review_status -eq "PENDING_REVIEW") {
                    $firstPendingId = [string]$row.id
                }
            }
        }
        if ($dupFlagCount -gt 0 -and $up2.Body.checksum_sha256 -eq $up1.Body.checksum_sha256) {
            Record-Result -Check "Scenario 3 (Re-upload DUPLICATE)" -Status "PASS" -Detail "doc=$dupDocId checksum sama tanpa error unique; $dupFlagCount baris ber-flag DUPLICATE"
        } else {
            Record-Result -Check "Scenario 3 (Re-upload DUPLICATE)" -Status "FAIL" -Detail "doc=$dupDocId dupFlagCount=$dupFlagCount pending=$($up2.Body.pending_review_count)"
        }

        if (-not $SkipDoubleApproveTest -and $null -ne $firstPendingId) {
            $app1 = Invoke-ApiJson -Method "POST" -Path "/api/staging/$firstPendingId/approve" -Token $Jwt -Body @{ resolution_note = "Uji M5 double-approve" }
            $app2 = Invoke-ApiJson -Method "POST" -Path "/api/staging/$firstPendingId/approve" -Token $Jwt -Body @{ resolution_note = "Uji M5 ulang (harus 409)" }
            if ($app1.StatusCode -eq 200 -and $app2.StatusCode -eq 409) {
                Record-Result -Check "Scenario 3 (Double-approve 409)" -Status "PASS" -Detail "approve #1=200, approve #2=409 ($($app2.Body.error_code))"
            } else {
                Record-Result -Check "Scenario 3 (Double-approve 409)" -Status "FAIL" -Detail "approve #1=$($app1.StatusCode), approve #2=$($app2.StatusCode) ($($app2.RawBody))"
            }
        } elseif ($SkipDoubleApproveTest) {
            Record-Result -Check "Scenario 3 (Double-approve 409)" -Status "SKIP" -Detail "Dilewati via -SkipDoubleApproveTest"
        }
    } else {
        Record-Result -Check "Scenario 3 (Re-upload DUPLICATE)" -Status "FAIL" -Detail "HTTP $($up2.StatusCode): $($up2.RawBody)"
    }
}

if (Test-Path $dupCsv) {
    $upDup = Invoke-MultipartUpload -Path "/api/documents/upload" -Token $Jwt -SourceType "csv_mutation" -FilePath $dupCsv -ContentType "text/csv"
    if ($upDup.StatusCode -eq 202 -and $null -ne $upDup.Body) {
        $stagingDup = Invoke-ApiJson -Method "GET" -Path "/api/staging?document_id=$($upDup.Body.document_id)&limit=100" -Token $Jwt
        $flagged = @($stagingDup.Body | Where-Object { @($_.flag_reasons) -contains "DUPLICATE" }).Count
        if ($flagged -gt 0) {
            Record-Result -Check "Scenario 3 (Fixture Duplicate CSV)" -Status "PASS" -Detail "doc=$($upDup.Body.document_id) flagged_duplicate=$flagged"
        } else {
            Record-Result -Check "Scenario 3 (Fixture Duplicate CSV)" -Status "FAIL" -Detail "Tidak ada baris ber-flag DUPLICATE pada doc=$($upDup.Body.document_id)"
        }
    } else {
        Record-Result -Check "Scenario 3 (Fixture Duplicate CSV)" -Status "FAIL" -Detail "HTTP $($upDup.StatusCode): $($upDup.RawBody)"
    }
} else {
    Record-Result -Check "Scenario 3 (Fixture Duplicate CSV)" -Status "FAIL" -Detail "File tidak ditemukan: $dupCsv"
}

# 4. Dashboard, P&L, Audit Logs, Chat History
$summary = Invoke-ApiJson -Method "GET" -Path "/api/dashboard/summary" -Token $Jwt
if ($summary.StatusCode -eq 200 -and $null -ne $summary.Body.cash_pnl_all_time) {
    $hasHppKas = $null -ne ($summary.Body.cash_pnl_all_time.PSObject.Properties["hpp_kas"])
    $menuCount = @($summary.Body.menu_hpp_summaries).Count
    Record-Result -Check "GET /api/dashboard/summary" -Status "PASS" -Detail "hpp_kas_present=$hasHppKas hpp_kas=$($summary.Body.cash_pnl_all_time.hpp_kas) menu_hpp_count=$menuCount pending=$($summary.Body.pending_review_count)"
} else {
    Record-Result -Check "GET /api/dashboard/summary" -Status "FAIL" -Detail "HTTP $($summary.StatusCode): $($summary.RawBody)"
}

$today = (Get-Date).ToString("yyyy-MM-dd")
$monthAgo = (Get-Date).AddDays(-30).ToString("yyyy-MM-dd")
$pnl = Invoke-ApiJson -Method "GET" -Path "/api/reports/pnl?from=$monthAgo&to=$today" -Token $Jwt
if ($pnl.StatusCode -eq 200 -and $null -ne $pnl.Body.current) {
    Record-Result -Check "GET /api/reports/pnl" -Status "PASS" -Detail "from=$monthAgo to=$today net_profit=$($pnl.Body.current.net_profit)"
} else {
    Record-Result -Check "GET /api/reports/pnl" -Status "FAIL" -Detail "HTTP $($pnl.StatusCode): $($pnl.RawBody)"
}

$audit = Invoke-ApiJson -Method "GET" -Path "/api/audit-logs?limit=20" -Token $Jwt
if ($audit.StatusCode -eq 200) {
    Record-Result -Check "GET /api/audit-logs" -Status "PASS" -Detail "count=$(@($audit.Body).Count)"
} else {
    Record-Result -Check "GET /api/audit-logs" -Status "FAIL" -Detail "HTTP $($audit.StatusCode): $($audit.RawBody)"
}

$chatGet = Invoke-ApiJson -Method "GET" -Path "/api/copilot/chat?limit=20" -Token $Jwt
if ($chatGet.StatusCode -eq 200) {
    Record-Result -Check "GET /api/copilot/chat" -Status "PASS" -Detail "count=$(@($chatGet.Body).Count)"
} else {
    Record-Result -Check "GET /api/copilot/chat" -Status "FAIL" -Detail "HTTP $($chatGet.StatusCode): $($chatGet.RawBody)"
}

# 5. SSE header auth check (Authorization: Bearer, never query string)
try {
    $sse = Test-SseHeaderAuth -Token $Jwt
    if ($sse.StatusCode -eq 200 -and $sse.ContentType -match "text/event-stream") {
        Record-Result -Check "GET /api/events/stream (Bearer)" -Status "PASS" -Detail "HTTP 200 Content-Type=$($sse.ContentType)"
    } else {
        Record-Result -Check "GET /api/events/stream (Bearer)" -Status "FAIL" -Detail "HTTP $($sse.StatusCode) Content-Type=$($sse.ContentType)"
    }
} catch {
    Record-Result -Check "GET /api/events/stream (Bearer)" -Status "FAIL" -Detail $_.Exception.Message
}

# 6. Optional cross-tenant isolation check (-SecondJwt)
if (-not [string]::IsNullOrWhiteSpace($SecondJwt) -and $null -ne $uploadedDocId) {
    $iso = Invoke-ApiJson -Method "GET" -Path "/api/documents/$uploadedDocId" -Token $SecondJwt
    if ($iso.StatusCode -eq 404) {
        Record-Result -Check "Tenant Isolation (Cross-read doc)" -Status "PASS" -Detail "SecondJwt mendapat HTTP 404 untuk doc Tenant A"
    } else {
        Record-Result -Check "Tenant Isolation (Cross-read doc)" -Status "FAIL" -Detail "Harap 404, dapat HTTP $($iso.StatusCode): $($iso.RawBody)"
    }
    try {
        $sse2 = Test-SseHeaderAuth -Token $SecondJwt
        if ($sse2.StatusCode -eq 200 -and $sse2.ContentType -match "text/event-stream") {
            Record-Result -Check "SSE Second Tenant (Bearer)" -Status "PASS" -Detail "HTTP 200 Content-Type=$($sse2.ContentType) (uji filter event silang manual via README_M5.md)"
        } else {
            Record-Result -Check "SSE Second Tenant (Bearer)" -Status "FAIL" -Detail "HTTP $($sse2.StatusCode) Content-Type=$($sse2.ContentType)"
        }
    } catch {
        Record-Result -Check "SSE Second Tenant (Bearer)" -Status "FAIL" -Detail $_.Exception.Message
    }
} else {
    Record-Result -Check "Tenant Isolation (-SecondJwt)" -Status "SKIP" -Detail "Berikan -SecondJwt untuk memverifikasi isolasi lintas tenant."
}

# 7. Optional LLM checks (-IncludeLlm)
if ($IncludeLlm) {
    $ledgerBefore = Invoke-ApiJson -Method "GET" -Path "/api/ledger?limit=200" -Token $Jwt
    $countBefore = if ($ledgerBefore.StatusCode -eq 200) { @($ledgerBefore.Body).Count } else { -1 }

    $chatPost = Invoke-ApiJson -Method "POST" -Path "/api/copilot/chat" -Token $Jwt -Body @{ message = "Ringkas total kas masuk dan kas keluar bisnis saya saat ini." }
    $ledgerAfter = Invoke-ApiJson -Method "GET" -Path "/api/ledger?limit=200" -Token $Jwt
    $countAfter = if ($ledgerAfter.StatusCode -eq 200) { @($ledgerAfter.Body).Count } else { -2 }

    if ($chatPost.StatusCode -eq 200 -and $countBefore -eq $countAfter) {
        $tools = (@($chatPost.Body.tools_used) -join ",")
        Record-Result -Check "POST /api/copilot/chat (LLM)" -Status "PASS" -Detail "HTTP 200 tools=[$tools] ledger_unchanged=$countBefore"
    } elseif ($chatPost.StatusCode -eq 429) {
        Record-Result -Check "POST /api/copilot/chat (LLM)" -Status "FAIL" -Detail "HTTP 429 kuota/rate limit LLM tercapai: $($chatPost.RawBody)"
    } else {
        Record-Result -Check "POST /api/copilot/chat (LLM)" -Status "FAIL" -Detail "HTTP $($chatPost.StatusCode) ledger=$countBefore->$countAfter body=$($chatPost.RawBody)"
    }

    if (-not [string]::IsNullOrWhiteSpace($ReceiptImagePath) -and (Test-Path $ReceiptImagePath)) {
        $ext = [System.IO.Path]::GetExtension($ReceiptImagePath).ToLowerInvariant()
        $mime = switch ($ext) { ".png" { "image/png" } ".webp" { "image/webp" } default { "image/jpeg" } }
        $rUp = Invoke-MultipartUpload -Path "/api/documents/upload" -Token $Jwt -SourceType "receipt_photo" -FilePath $ReceiptImagePath -ContentType $mime
        if ($rUp.StatusCode -eq 202 -and $null -ne $rUp.Body) {
            $docState = Wait-DocumentSettled -Token $Jwt -DocumentId ([string]$rUp.Body.document_id) -TimeoutSecs $PollTimeoutSecs
            if ($null -ne $docState -and $docState.pipeline_status -eq "PENDING_REVIEW") {
                $stg = Invoke-ApiJson -Method "GET" -Path "/api/staging?document_id=$($rUp.Body.document_id)&limit=50" -Token $Jwt
                $flags = @($stg.Body | ForEach-Object { @($_.flag_reasons) }) -join ","
                Record-Result -Check "Scenario 1 (Receipt Photo LLM)" -Status "PASS" -Detail "doc=$($rUp.Body.document_id) status=PENDING_REVIEW flags=[$flags]"
            } else {
                $detail = if ($null -eq $docState) { "timeout" } else { "status=$($docState.pipeline_status) err=$($docState.error_message)" }
                Record-Result -Check "Scenario 1 (Receipt Photo LLM)" -Status "FAIL" -Detail $detail
            }
        } else {
            Record-Result -Check "Scenario 1 (Receipt Photo LLM)" -Status "FAIL" -Detail "HTTP $($rUp.StatusCode) Retry-After=$($rUp.RetryAfter): $($rUp.RawBody)"
        }
    } else {
        Record-Result -Check "Scenario 1 (Receipt Photo LLM)" -Status "SKIP" -Detail "Berikan -ReceiptImagePath untuk menguji upload nota gambar."
    }

    if (-not [string]::IsNullOrWhiteSpace($ChatImagePath) -and (Test-Path $ChatImagePath)) {
        $ledgerPreChat = Invoke-ApiJson -Method "GET" -Path "/api/ledger?limit=200" -Token $Jwt
        $preCount = @($ledgerPreChat.Body).Count
        $ext = [System.IO.Path]::GetExtension($ChatImagePath).ToLowerInvariant()
        $mime = switch ($ext) { ".png" { "image/png" } ".webp" { "image/webp" } default { "image/jpeg" } }
        $cUp = Invoke-MultipartUpload -Path "/api/documents/upload" -Token $Jwt -SourceType "chat_screenshot" -FilePath $ChatImagePath -ContentType $mime
        if ($cUp.StatusCode -eq 202 -and $null -ne $cUp.Body) {
            $docState = Wait-DocumentSettled -Token $Jwt -DocumentId ([string]$cUp.Body.document_id) -TimeoutSecs $PollTimeoutSecs
            $ledgerPostChat = Invoke-ApiJson -Method "GET" -Path "/api/ledger?limit=200" -Token $Jwt
            $postCount = @($ledgerPostChat.Body).Count
            if ($null -ne $docState -and $docState.pipeline_status -eq "PENDING_REVIEW" -and $preCount -eq $postCount) {
                Record-Result -Check "Scenario 2 (Chat Screenshot LLM)" -Status "PASS" -Detail "doc=$($cUp.Body.document_id) status=PENDING_REVIEW ledger_unchanged=$preCount"
            } else {
                $detail = if ($null -eq $docState) { "timeout" } else { "status=$($docState.pipeline_status) err=$($docState.error_message) ledger=$preCount->$postCount" }
                Record-Result -Check "Scenario 2 (Chat Screenshot LLM)" -Status "FAIL" -Detail $detail
            }
        } else {
            Record-Result -Check "Scenario 2 (Chat Screenshot LLM)" -Status "FAIL" -Detail "HTTP $($cUp.StatusCode) Retry-After=$($cUp.RetryAfter): $($cUp.RawBody)"
        }
    } else {
        Record-Result -Check "Scenario 2 (Chat Screenshot LLM)" -Status "SKIP" -Detail "Berikan -ChatImagePath untuk menguji upload screenshot chat."
    }
} else {
    Record-Result -Check "LLM Tests (-IncludeLlm)" -Status "SKIP" -Detail "Dilewati; tambahkan -IncludeLlm untuk menguji Gemini live."
}

Write-Host ""
Write-Host "Ringkasan Verifikasi M5:" -ForegroundColor Cyan
$script:Results | Format-Table -AutoSize

$failCount = @($script:Results | Where-Object { $_.Status -eq "FAIL" }).Count
if ($failCount -gt 0) {
    exit 1
}
exit 0
