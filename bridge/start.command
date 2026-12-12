#!/bin/bash
# Doble clic para arrancar el puente ROLLPAD: Traktor (Ableton Link) y MIDI USB (mesas Pioneer, controladores).
cd "$(dirname "$0")" || exit 1
PY=""
for c in /opt/homebrew/bin/python3 /usr/local/bin/python3 python3; do
  if command -v "$c" >/dev/null 2>&1; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "No encuentro Python 3. Instálalo desde https://www.python.org/downloads/ y vuelve a abrir este archivo."
  read -r -p "Pulsa Enter para cerrar"; exit 1
fi
if [ ! -x .venv/bin/python ]; then
  echo "Primera vez: instalando lo necesario (hace falta internet)..."
  "$PY" -m venv .venv && .venv/bin/pip install -q --upgrade pip && .venv/bin/pip install -q -r requirements.txt || {
    rm -rf .venv; echo "La instalación ha fallado."; read -r -p "Pulsa Enter para cerrar"; exit 1; }
fi
# Versiones anteriores del puente no traían MIDI: se instala la primera vez que falte.
if ! .venv/bin/python -c "import rtmidi" 2>/dev/null; then
  echo "Instalando soporte MIDI (hace falta internet)..."
  .venv/bin/pip install -q -r requirements.txt || echo "No se pudo instalar MIDI; Traktor LINK sigue funcionando."
fi
exec .venv/bin/python -I -u xpad_bridge.py "$@"
