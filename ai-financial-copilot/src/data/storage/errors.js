/** Kesalahan data dengan pesan yang aman ditampilkan ke pengguna. */
export class DataError extends Error {
  constructor(code, message, cause) {
    super(message, { cause });
    this.name = "DataError";
    this.code = code; // unavailable | quota | corrupt | invalid | not_found | unsupported_version | migration
  }
}
