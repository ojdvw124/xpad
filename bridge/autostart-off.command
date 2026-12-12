#!/bin/bash
# Quita el arranque automático del puente ROLLPAD.
LABEL="com.rollpad.bridge"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
echo "Arranque automático quitado. La copia en ~/Library/Application Support/ROLLPAD se puede borrar a mano."
read -r -p "Pulsa Enter para cerrar"
