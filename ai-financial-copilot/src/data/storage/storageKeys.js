export const NAMESPACE = "aifc:";

export const KEYS = Object.freeze({
  database: "db",
  migrationBackup: "db:backup-migration",
  resetBackup: "db:backup-reset",
  chats: "chats",
  chatsBackup: "chats:backup",
});

/** Kunci sebelum Fase 1.2.3 (tanpa namespace). Disalin sekali, tidak dihapus. */
export const LEGACY_CHATS_KEY = "copilot-chats";
