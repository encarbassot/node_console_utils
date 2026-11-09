#!/usr/bin/env bash
# Un script de bash normal que anuncia sus pasos. Se lanza envuelto:
#
#   node bin/steps.mjs --title "Desplegar demo" -- examples/despliegue.sh
#
# Con terminal: vista de pasos con colores, tiempo por paso y (desde la 2ª vez) barra ≈.
# Sin terminal (cron, CI, | tee): estas mismas líneas, tal cual.
set -euo pipefail

echo "▸ Comprobar el entorno"
echo "  node $(node -v)"
sleep 0.5

echo "▸ Compilar"
for i in 1 2 3; do echo "  módulo $i de 3"; sleep 0.4; done

echo "▸ Subir"
sleep 0.8
echo "  ✓ 12 ficheros"          # con sangría: un detalle, no el final

echo "✓ demo en vivo en https://example.org"
