// Nominal dan persentase. Modul domain murni: tanpa DOM, window, atau React.

/** Pembulatan rupiah utuh (setengah dibulatkan ke atas, sama dengan Math.round). */
export const roundRupiah = (n) => Math.round(n);

/** "Rp1.500.000"; nilai negatif memakai tanda minus U+2212. */
export const rp = (n) => (n < 0 ? "−" : "") + "Rp" + Math.abs(n).toLocaleString("id-ID");

/** Persentase maksimal satu desimal; "—" bila tidak tersedia. */
export const pct = (f) => (f == null ? "—" : f.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + "%");
