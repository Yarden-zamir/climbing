import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-700.css";
import "./styles/base.css";
import "./styles/controls.css";
import "./styles/crew.css";
import "./styles/albums.css";
import "./styles/locations.css";
import "./styles/memes.css";
import "./styles/pages.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { startClub } from "./club-data";
import { forgetOldApp } from "./legacy";

forgetOldApp();
void startClub();
if (import.meta.env.PROD) void navigator.serviceWorker?.register("/sw.js");

createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
