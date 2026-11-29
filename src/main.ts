import "./ui/styles.css";
import { mount } from "svelte";
import App from "./ui/App.svelte";

const app = mount(App, { target: document.getElementById("app")! });

// Offline support and background updates for the web app and PWA (not the desktop/mobile apps,
// which carry their files inside the app).
if (import.meta.env.PROD && "serviceWorker" in navigator && !("__TAURI_INTERNALS__" in window) && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => undefined);
}

export default app;
