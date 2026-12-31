import React, { useEffect, useRef } from "react";
import { useAppActions, useAppState } from "../../app/AppStore.jsx";

export default function LeaveDialog() {
  const { pendingLeave } = useAppState();
  const { confirmLeave, cancelLeave } = useAppActions();
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (pendingLeave && !dialog.open) dialog.showModal();
    if (!pendingLeave && dialog.open) dialog.close();
  }, [pendingLeave]);

  return (
    <dialog
      id="leave"
      ref={ref}
      aria-label="Konfirmasi pindah halaman"
      // Event close datang belakangan; abaikan bila dialog sudah dibuka lagi.
      onClose={() => !ref.current.open && cancelLeave()}
    >
      <h2>Buang perubahan?</h2>
      <p>{pendingLeave?.message}</p>
      <br />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={cancelLeave}>
          Tetap di sini
        </button>
        <button type="button" className="pri" onClick={confirmLeave}>
          Buang dan lanjut
        </button>
      </div>
      {/* Slot untuk toast prototype. React tidak pernah merender anak di sini. */}
      <div data-legacy-slot="" />
    </dialog>
  );
}
