import React from "react";
import Icon from "./Icon";

export default function Navigation({ page = 0, onNavigate, onOpenAdd }) {
  const items = [
    [0, "Dashboard", "layout-dashboard"],
    [1, "Transaksi", "arrow-left-right"],
    [2, "Manajemen Menu", "utensils"],
    [3, "Analisis Food Cost", "pie-chart"],
    [4, "Laporan Keuangan", "file-text"],
    [5, "AI Co-Pilot", "sparkles"],
    [6, "Insight & Notifikasi", "bell"],
    [7, "Pengaturan", "settings"],
    [8, "Profil Bisnis", "store"],
  ];

  return (
    <>
      <aside id="side" aria-label="Navigasi utama">
        {items.map(([idx, label, icon]) => (
          <button
            key={label}
            className={page === idx ? "on" : ""}
            onClick={() => (window.go ? window.go(idx) : onNavigate?.(idx))}
          >
            <Icon name={icon} />
            <span>{label}</span>
          </button>
        ))}
        <button
          style={{ marginTop: "auto" }}
          className={page === 9 ? "on" : ""}
          onClick={() => (window.go ? window.go(9) : onNavigate?.(9))}
        >
          <Icon name="circle-user" />
          <span>Akun Saya</span>
        </button>
      </aside>
      <nav className="bot" id="bot">
        <button className={page === 0 ? "on" : ""} onClick={() => window.go?.(0)}>
          <Icon name="layout-dashboard" />
          <span>Dashboard</span>
        </button>
        <button className={page === 1 ? "on" : ""} onClick={() => window.go?.(1)}>
          <Icon name="arrow-left-right" />
          <span>Transaksi</span>
        </button>
        <button onClick={() => (window.openForm ? window.openForm({}) : onOpenAdd?.())}>
          <Icon name="plus-circle" />
          <span>Catat</span>
        </button>
        <button className={page === 5 ? "on" : ""} onClick={() => window.go?.(5)}>
          <Icon name="sparkles" />
          <span>AI</span>
        </button>
        <button className={page === 6 ? "on" : ""} onClick={() => window.go?.(6)}>
          <Icon name="bell" />
          <span>Insight</span>
        </button>
      </nav>
    </>
  );
}
