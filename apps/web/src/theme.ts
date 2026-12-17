// Tema Mantine com os tokens da marca amorim-co.de.
import { createTheme, type MantineColorsTuple } from "@mantine/core";

/** Verde-água da marca; o índice 5 é o #00c9ae e o 9 é o #00594e (texto sobre fundo claro). */
const brand: MantineColorsTuple = [
  "#e6fbf8",
  "#c2f4ed",
  "#92ebdf",
  "#5de0cf",
  "#2ed4bf",
  "#00c9ae",
  "#00a58f",
  "#008471",
  "#00705f",
  "#00594e",
];

const accent: MantineColorsTuple = [
  "#eef3ff",
  "#dbe5fe",
  "#b9cbfc",
  "#8faaf9",
  "#6384f3",
  "#3b62ea",
  "#1d4ed8",
  "#1a42b8",
  "#173894",
  "#142f78",
];

export const theme = createTheme({
  primaryColor: "brand",
  primaryShade: 5,
  autoContrast: true,
  luminanceThreshold: 0.4,
  colors: { brand, accent },
  black: "#121722",
  white: "#ffffff",
  fontFamily:
    'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontFamilyMonospace: 'ui-monospace, "JetBrains Mono", "Fira Code", Menlo, Consolas, monospace',
  headings: { fontWeight: "650" },
  defaultRadius: "md",
  other: { textSecondary: "#4a5260", tealDark: "#00594e" },
});
