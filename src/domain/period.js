// Satu-satunya sumber perhitungan periode (Dashboard, Laporan, AI Co-Pilot).
// Tanggal = "YYYY-MM-DD" menurut kalender lokal perangkat; rentang selalu inklusif.
// Waktu sekarang selalu bisa diinjeksi (`now`) untuk pengujian dan simulasi.

const DAY_MS = 864e5;
export const MAX_RANGE_DAYS = 3660; // ±10 tahun; mencegah tahun salah ketik membekukan grafik

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const pad = (n, width = 2) => String(n).padStart(width, "0");

/** Tanggal kalender lokal, bukan UTC. */
export const localDate = (date = new Date()) => `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** "YYYY-MM-DDTHH:mm" lokal, untuk input datetime-local. */
export const localDateTime = (date = new Date()) => `${localDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

export const getToday = (now = () => new Date()) => localDate(now());

/** Geser tanggal "YYYY-MM-DD" sebanyak n hari. */
export const day = (date, n) => new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10);

/** Jumlah hari dalam rentang, inklusif. */
export const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;

/** Rentang sebelumnya dengan panjang sama, berakhir sehari sebelum `from`. */
export const previousRange = (from, to) => [day(from, -daysBetween(from, to)), day(from, -1)];

export const isValidDate = (date) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && day(date, 0) === date;

export const isValidRange = (from, to) =>
  isValidDate(from) && isValidDate(to) && from <= to && daysBetween(from, to) <= MAX_RANGE_DAYS;

/** `date` boleh berisi jam ("YYYY-MM-DDTHH:mm"); hanya tanggalnya yang dibandingkan. */
export const inRange = (date, from, to) => {
  const d = date.slice(0, 10);
  return d >= from && d <= to;
};

const parts = (date) => date.split("-").map(Number);

export const monthName = (date, { short = false } = {}) => (short ? SHORT_MONTHS : MONTHS)[parts(date)[1] - 1];

/** "1–26 Desember 2026". `year: false` menghilangkan tahun bila kedua ujung di tahun yang sama. */
export function formatRange(from, to = from, { short = false, year = true } = {}) {
  const [y1, , d1] = parts(from);
  const [y2, , d2] = parts(to);
  const end = `${d2} ${monthName(to, { short })}`;
  if (y1 !== y2) return `${d1} ${monthName(from, { short })} ${y1}–${end} ${y2}`;
  const tail = year ? ` ${y2}` : "";
  if (from === to) return end + tail;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${d1}–${end}${tail}`;
  return `${d1} ${monthName(from, { short })}–${end}${tail}`;
}

const monthStart = (date) => date.slice(0, 8) + "01";
export const monthEnd = (date) => {
  const [y, m] = parts(date);
  return day(monthStart(date), new Date(Date.UTC(y, m, 0)).getUTCDate() - 1);
};

// preset -> [awal, akhir, awalPembanding, akhirPembanding]
const PRESET_RANGES = {
  today: (t) => [t, t, ...previousRange(t, t)],
  last7: (t) => [day(t, -6), t, ...previousRange(day(t, -6), t)],
  // Dibandingkan dengan tanggal yang sama bulan lalu; berhenti di akhir bulan yang lebih pendek.
  thisMonth: (t) => {
    const start = monthStart(t);
    const prevEnd = day(start, -1);
    const sameDay = prevEnd.slice(0, 8) + t.slice(8);
    return [start, t, monthStart(prevEnd), sameDay < prevEnd ? sameDay : prevEnd];
  },
  lastMonth: (t) => {
    const end = day(monthStart(t), -1);
    const prevEnd = day(monthStart(end), -1);
    return [monthStart(end), end, monthStart(prevEnd), prevEnd];
  },
  custom: (_t, from, to) => {
    if (!isValidRange(from, to)) throw new RangeError("Rentang tanggal tidak valid.");
    return [from, to, ...previousRange(from, to)];
  },
};

export const PRESETS = Object.freeze(Object.keys(PRESET_RANGES));

/**
 * {preset, startDate, endDate, label, previousStartDate, previousEndDate, previousLabel}
 * `from` dan `to` hanya dipakai preset "custom".
 */
export function periodRange(preset, { today = getToday(), from, to } = {}) {
  if (!PRESETS.includes(preset)) throw new RangeError(`Preset periode tidak dikenal: ${preset}`);
  const [startDate, endDate, previousStartDate, previousEndDate] = PRESET_RANGES[preset](today, from, to);
  return {
    preset,
    startDate,
    endDate,
    label: formatRange(startDate, endDate),
    previousStartDate,
    previousEndDate,
    previousLabel:
      preset === "lastMonth"
        ? monthName(previousStartDate)
        : formatRange(previousStartDate, previousEndDate, { short: true, year: false }),
  };
}
