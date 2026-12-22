#!/bin/bash
# Abre la app en un iPhone simulado y comprueba que envía la ubicación al frente y en segundo plano,
# y que se apaga cuando el servidor responde "false". Uso (desde movil/): bash pruebas-ios/probar.sh
set -u
APP=build/Build/Products/Debug-iphonesimulator/App.app
UDID=$(xcrun simctl list devices available | grep -m1 -E '^ +iPhone' | grep -oE '[0-9A-F-]{36}')
ahora() { node -p 'Date.now()'; }
envios() { node -e "const fs=require('fs'); const t=+process.argv[1]; const l=fs.existsSync('envios.log')?fs.readFileSync('envios.log','utf8').trim().split('\n').map(JSON.parse):[]; console.log(l.filter(x=>x.t>=t).length)" "$1"; }

node pruebas-ios/servidor.js & SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null' EXIT

xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl install "$UDID" "$APP"
xcrun simctl privacy "$UDID" grant location co.nruta.app
xcrun simctl location "$UDID" start --speed=10 6.2400,-75.5800 6.3000,-75.5200
xcrun simctl launch "$UDID" co.nruta.app

# El primer arranque en una Mac de GitHub es lento: se cuenta desde el primer envío (máximo 3 min).
INICIO=$(ahora)
for i in $(seq 1 90); do [ -s envios.log ] && break; sleep 2; done
ARRANQUE=$(( ($(ahora) - INICIO) / 1000 ))
T=$(ahora); sleep 60; FRENTE=$(envios "$T")
xcrun simctl launch "$UDID" com.apple.Preferences >/dev/null
sleep 5; T=$(ahora); sleep 60; FONDO=$(envios "$T")
touch fin; sleep 25; T=$(ahora); sleep 30; DESPUES=$(envios "$T")
VIVA=$(xcrun simctl spawn "$UDID" launchctl list | grep -c co.nruta.app)

RESUMEN="primer envío a los $ARRANQUE s; al frente (60 s): $FRENTE envíos; en segundo plano (60 s): $FONDO; después de terminar el turno: $DESPUES; app viva: $VIVA"
echo "::notice title=Prueba en iPhone simulado::$RESUMEN"
echo "primer envío: $(head -1 envios.log 2>/dev/null)"
if [ "$FRENTE" -ge 3 ] && [ "$FONDO" -ge 3 ] && [ "$DESPUES" -eq 0 ] && [ "$VIVA" -ge 1 ]; then exit 0; fi
echo "::error title=Prueba en iPhone simulado::$RESUMEN"
exit 1
