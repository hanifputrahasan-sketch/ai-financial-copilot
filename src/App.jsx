import React, { useEffect, useState } from "react";
import "./App.css";
import Navigation from "./components/Navigation";
import TransactionModal from "./components/TransactionModal";
import { PROTOTYPE_JS } from "./services/prototypeSource";
import { mountPrototypeRuntime } from "./services/prototypeRuntime";

export default function App() {
  const [page, setPage] = useState(0);

  useEffect(() => {
    mountPrototypeRuntime(PROTOTYPE_JS, setPage);
  }, []);

  return (
    <>
      <Navigation page={page} onNavigate={setPage} />
      <main id="main" />
      <TransactionModal />
    </>
  );
}
