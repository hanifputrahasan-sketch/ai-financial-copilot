import React from "react";
import "./App.css";
import { AppProvider } from "./app/AppStore.jsx";
import { AuthProvider } from "./features/auth/AuthContext.jsx";
import AppShell from "./app/AppShell.jsx";

export default function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </AuthProvider>
  );
}
