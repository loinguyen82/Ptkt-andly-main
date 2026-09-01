import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./performance.css";
import "./chart-background.css";
import "./mobile-density.css";
import { installTimeframeReactionChartOverlay } from "./chart-reaction-overlay";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

installTimeframeReactionChartOverlay();