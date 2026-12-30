import React from "react";
import "./App.css";
import { AppProvider } from "./app/AppStore.jsx";
import AppShell from "./app/AppShell.jsx";

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
