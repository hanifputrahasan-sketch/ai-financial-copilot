// Formatter dan parser nominal uang berbasis STRING murni (tanpa kalkulasi float JS).
// Seluruh nilai moneter dari/ke backend Rust memakai string desimal (serde-with-str).

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

/**
 * Normalisasi input user/API ke string desimal kanonik atau `null` jika tidak valid.
 * Contoh: "1500000" -> "1500000", "12500.50" -> "12500.50", "-5000.00" -> "-5000.00".
 * Tidak pernah mengonversi melalui Number / parseFloat.
 */
export function normalizeDecimalString(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    raw = String(raw);
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\s+/g, "");
  if (!trimmed) return null;
  const match = DECIMAL_RE.exec(trimmed);
  if (!match) return null;
  const sign = match[1] ? "-" : "";
  const intPart = match[2].replace(/^0+(?=\d)/, "");
  const fracPart = match[3] ?? "";
  // Hindari "-0" / "-0.00"
  const isZero = intPart === "0" && /^0*$/.test(fracPart);
  if (isZero) return fracPart ? `0.${fracPart}` : "0";
  return fracPart ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}`;
}

/**
 * Parsing input rupiah gaya Indonesia (mis. "1.500.000", "Rp 25.000,50", "15000.50")
 * ke string desimal bertitik ("1500000", "25000.50", "15000.50") tanpa float.
 */
export function parseRupiahInput(raw) {
  if (typeof raw !== "string") return null;
  let cleaned = raw.trim().replace(/^[Rr][Pp]\s*/, "").replace(/\s+/g, "");
  if (!cleaned) return null;
  cleaned = cleaned.replace(/\u2212/g, "-");
  if (cleaned.includes(",") && cleaned.includes(".")) {
    // Format Indonesia: titik pemisah ribuan, koma desimal
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (cleaned.includes(",")) {
    cleaned = cleaned.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    // Format ribuan seperti "1.500.000"
    cleaned = cleaned.replace(/\./g, "");
  }
  return normalizeDecimalString(cleaned);
}

/** Sisipkan titik pemisah ribuan pada string integer non-negatif. */
function groupThousands(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Format string desimal backend menjadi Rupiah Indonesia tanpa float.
 * Contoh:
 * - "1500000.00" -> "Rp1.500.000"
 * - "-250000.50" -> "−Rp250.000,50" (tanda minus U+2212)
 * - null / ""    -> "—"
 */
export function formatRupiahString(raw, { showDecimals = "nonzero" } = {}) {
  const normalized = normalizeDecimalString(raw);
  if (normalized === null) return "—";
  const isNeg = normalized.startsWith("-");
  const unsigned = isNeg ? normalized.slice(1) : normalized;
  const [intPart, rawFrac = ""] = unsigned.split(".");

  let frac = rawFrac;
  if (showDecimals === "never") {
    frac = "";
  } else if (showDecimals === "nonzero") {
    frac = rawFrac.replace(/0+$/, "");
  }

  const formattedInt = groupThousands(intPart);
  const formattedFrac = frac ? `,${frac}` : "";
  return `${isNeg ? "−" : ""}Rp${formattedInt}${formattedFrac}`;
}

/**
 * Format string persentase dari backend (mis. "35.00" -> "35%", "42.50" -> "42,5%").
 * Tidak pernah memakai float JS.
 */
export function formatPercentString(raw) {
  const normalized = normalizeDecimalString(raw);
  if (normalized === null) return "—";
  const isNeg = normalized.startsWith("-");
  const unsigned = isNeg ? normalized.slice(1) : normalized;
  const [intPart, rawFrac = ""] = unsigned.split(".");
  const frac = rawFrac.replace(/0+$/, "");
  return `${isNeg ? "−" : ""}${groupThousands(intPart)}${frac ? `,${frac}` : ""}%`;
}

/** Bandingkan string desimal terhadap 0 secara eksak tanpa float. Mengembalikan -1 | 0 | 1 | null. */
export function compareDecimalToZero(raw) {
  const normalized = normalizeDecimalString(raw);
  if (normalized === null) return null;
  if (normalized.startsWith("-")) return -1;
  const [intPart, fracPart = ""] = normalized.split(".");
  return intPart === "0" && /^0*$/.test(fracPart) ? 0 : 1;
}
