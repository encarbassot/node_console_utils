#!/usr/bin/env bash
# Preguntas, cajas y progreso desde bash con mtui (node bin/mtui.mjs …).
set -euo pipefail
mtui() { node "$(dirname "$0")/../bin/mtui.mjs" "$@"; }

nombre=$(mtui input --label "¿Cómo te llamas?" --placeholder "nombre")
que=$(mtui choose --title "¿Qué despliego?" web api todo)
mtui confirm "¿Desplegar $que, $nombre?" || exit 1
for p in 10 40 70 100; do echo "$p copiando"; sleep 0.3; done | mtui progress --title "Copiando"
mtui box --title "Hecho" "Desplegado: $que"
