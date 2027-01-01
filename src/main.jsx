import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./index.css";
import "./animations.js";
import App from "./App.jsx";
import "./theme.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

