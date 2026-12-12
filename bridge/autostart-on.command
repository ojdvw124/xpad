#!/bin/bash
# Deja el puente ROLLPAD siempre en marcha: arranca al iniciar sesión en el Mac y se
# reinicia solo si se cierra. Vuelve a abrir este archivo después de actualizar la app.
# macOS no deja leer el Escritorio a programas de arranque, así que la app se copia a
# ~/Library/Application Support/ROLLPAD y se ejecuta desde ahí.
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$HOME/Library/Application Support/ROLLPAD"
LABEL="com.rollpad.bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/rollpad-bridge.log"

PY=""
for c in /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  if [ -x "$c" ]; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "No encuentro Python 3. Instálalo desde https://www.python.org/downloads/"
  read -r -p "Pulsa Enter para cerrar"; exit 1
fi

echo "Copiando la app a $DEST ..."
mkdir -p "$DEST/bridge" "$DEST/samples" "$DEST/icons"
for f in index.html style.css app.js sounds.js onset-worklet.js manifest.webmanifest; do
  [ -f "$SRC/$f" ] && cp "$SRC/$f" "$DEST/"
done
cp "$SRC"/samples/* "$DEST/samples/" 2>/dev/null
cp "$SRC"/icons/* "$DEST/icons/" 2>/dev/null
cp "$SRC/bridge/xpad_bridge.py" "$SRC/bridge/requirements.txt" "$DEST/bridge/"

if [ ! -x "$DEST/bridge/.venv/bin/python" ]; then
  echo "Instalando lo necesario (hace falta internet)..."
  "$PY" -m venv "$DEST/bridge/.venv" || { echo "No se pudo crear el entorno."; read -r -p "Enter"; exit 1; }
fi
"$DEST/bridge/.venv/bin/pip" install -q --upgrade pip >/dev/null 2>&1
"$DEST/bridge/.venv/bin/pip" install -q -r "$DEST/bridge/requirements.txt" || {
  echo "La instalación ha fallado."; read -r -p "Pulsa Enter para cerrar"; exit 1; }

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$DEST/bridge/.venv/bin/python</string>
    <string>-I</string>
    <string>-u</string>
    <string>$DEST/bridge/xpad_bridge.py</string>
  </array>
  <key>WorkingDirectory</key><string>$DEST/bridge</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PL

# Stop a bridge opened by hand so the port is free.
pkill -f " xpad_bridge.py" 2>/dev/null
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
# bootout returns before the old bridge has fully stopped: wait, then retry bootstrap.
for _ in 1 2 3 4 5 6 7 8 9 10; do
  launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break
  sleep 0.5
done
ok=""
for _ in 1 2 3; do
  if launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || { echo "No se pudo registrar el arranque automático."; read -r -p "Enter"; exit 1; }

sleep 3
echo
echo "Listo: el puente arranca solo con el Mac."
grep -E "abre en Safari|prueba con la IP" "$LOG" | tail -2
echo
echo "Registro: $LOG   ·   Para quitarlo: autostart-off.command"
read -r -p "Pulsa Enter para cerrar"
