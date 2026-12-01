import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { LicenceGate } from "./licence";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LicenceGate>
      <App />
    </LicenceGate>
  </StrictMode>,
);
