import { defineConfig } from "wxt";

const at = (dir: string) =>
  Object.fromEntries([16, 32, 48, 128].map((n) => [String(n), `${dir}/${n}.png`]));
const ICONS = at("icons");
const TOOLBAR = at("icons/toolbar");

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Radar de Vagas",
    description:
      "Ponte local entre o Radar de Vagas e o seu Chrome. Por padrão nunca envia candidaturas.",
    minimum_chrome_version: "120",
    // `debugger` não pode ser opcional no Chrome; só é anexado durante cada ação.
    permissions: ["scripting", "storage", "alarms", "tabGroups", "debugger"],
    icons: ICONS,
    action: { default_title: "Radar de Vagas", default_icon: TOOLBAR },
    commands: {
      _execute_action: {
        suggested_key: { default: "Alt+Shift+R" },
        description: "Abrir o painel do Radar de Vagas",
      },
    },
    host_permissions: ["<all_urls>"],
  },
});
