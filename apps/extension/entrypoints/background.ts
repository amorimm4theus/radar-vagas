import { detachLeftovers } from "../lib/cdp";
import { createConnection, KEYS } from "../lib/connection";
import { createHandlers } from "../lib/handlers";

export default defineBackground(() => {
  // Clique no ícone abre o painel lateral (no lugar do antigo popup).
  void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

  const conn = createConnection(createHandlers());
  const KEEPALIVE = "radar-keepalive";

  // Rede de segurança: o alarme acorda o service worker e reconecta se o socket caiu.
  chrome.alarms.create(KEEPALIVE, { periodInMinutes: 0.5 });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === KEEPALIVE) void conn.connect();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "connect") void conn.reconnectNow();
    if (msg?.type === "disconnect") conn.disconnect();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (KEYS.token in changes || KEYS.serverUrl in changes)) {
      void conn.reconnectNow();
    }
  });
  const cleanup = () => void detachLeftovers(chrome.debugger).catch(() => undefined);
  chrome.runtime.onStartup.addListener(() => {
    cleanup();
    void conn.connect();
  });
  chrome.runtime.onInstalled.addListener(() => {
    cleanup();
    void conn.connect();
  });
  void conn.connect();
});
