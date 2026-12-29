import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./styles/index.css";
import { App } from "./App";
import { AdminRecovery } from "./components/shell/AdminRecovery";
import {
  isAdminPath,
  updateKomariServiceWorker,
} from "./utils/komariServiceWorker";
import { tryRecoverChunkLoadError } from "./utils/chunkRecovery";

// Vite 动态导入预加载失败（常见于主题升级后旧页面请求已删除的旧哈希 JS）：自动单次刷新恢复。
window.addEventListener("vite:preloadError", (event) => {
  const payload =
    "payload" in event
      ? (event as Event & { payload?: unknown }).payload
      : new Error("Failed to fetch dynamically imported module");
  if (tryRecoverChunkLoadError(payload)) {
    event.preventDefault();
  }
});

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("#root not found");
const root = rootEl;

async function bootstrap() {
  if (isAdminPath(window.location.pathname)) {
    createRoot(root).render(
      <StrictMode>
        <AdminRecovery />
      </StrictMode>,
    );
    return;
  }

  void updateKomariServiceWorker();

  if (
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).get("mock") === "1"
  ) {
    const { installDevMockApi } = await import("./dev/mockApi");
    installDevMockApi();
  }

  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap();
