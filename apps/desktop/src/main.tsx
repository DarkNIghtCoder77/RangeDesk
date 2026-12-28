import { createRoot } from "react-dom/client";
import App from "./App";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ProgressWindow } from "./ProgressWindow";
import "./styles.css";
import { Incoming } from "./Incoming";
const label = isTauri() ? getCurrentWindow().label : "main";
createRoot(document.getElementById("root")!).render(
  label === "incoming" ? (
    <Incoming />
  ) : label.startsWith("progress-") ? (
    <ProgressWindow id={label.slice(9)} />
  ) : (
    <App />
  ),
);
