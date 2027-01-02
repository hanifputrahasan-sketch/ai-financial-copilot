export const rp = (n) => (n < 0 ? "−" : "") + "Rp" + Math.abs(n).toLocaleString("id-ID");
export const pct = (f) => (f == null ? "—" : f.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + "%");
export const esc = (t) => String(t ?? "").replace(/</g, "&lt;");
export const q_ = (t) => esc(String(t ?? "")).replace(/"/g, "&quot;");
export const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
export const tgl = (d) =>
  new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
