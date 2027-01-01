import React from "react";
import { useData } from "../store/useData.js";
import { selectStatus } from "../store/selectors.js";

// Hanya tampil bila penyimpanan bermasalah.
export default function StorageNotice() {
  const status = useData(selectStatus);
  if (status.persistent) return null;

  return (
    <p className="warn" role="alert" style={{ position: "fixed", left: 16, right: 16, bottom: 72, zIndex: 20 }}>
      {status.message}{" "}
      {status.temporary
        ? "Perubahan terakhir tidak tersimpan."
        : "Aplikasi berjalan dengan data sementara; perubahan tidak disimpan dan data lama tidak diubah."}
    </p>
  );
}
