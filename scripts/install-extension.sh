#!/usr/bin/env bash
# Compila a extensão e copia para uma pasta fixa (~/radar-vagas-extensao),
# que é a pasta que você escolhe uma única vez em "Carregar sem compactação".
# Depois de atualizar, basta clicar em "Recarregar" no card da extensão em chrome://extensions.
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="${RADAR_EXTENSION_DIR:-$HOME/radar-vagas-extensao}"
pnpm --filter @radar/extension build >/dev/null
mkdir -p "$DEST"
rsync -a --delete apps/extension/.output/chrome-mv3/ "$DEST/"
echo "Extensão pronta em: $DEST"
echo "Token: copie na página Extensão do portal (http://127.0.0.1:4319/extensao)."
