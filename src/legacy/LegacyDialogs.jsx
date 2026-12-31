import React, { memo } from "react";

// Wadah kosong; isinya sepenuhnya dikelola prototype.
function LegacyDialogs() {
  return (
    <>
      <dialog id="dlg" aria-label="Form transaksi" />
      <dialog id="cf" aria-label="Konfirmasi hapus" />
      <dialog id="dr" aria-label="Panel" />
    </>
  );
}

export default memo(LegacyDialogs);
