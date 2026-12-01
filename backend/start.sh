#!/bin/sh
# Orden de arranque de producción (Render). Se ejecuta desde backend/ con las dependencias ya
# instaladas. El plan gratuito no tiene preDeployCommand ni Shell, así que todo va aquí.
#
# `set -e`: si un paso falla, el script termina y la API no arranca. Cada paso se puede repetir
# sin riesgo: alembic solo aplica lo que falta y app.seeds solo inserta lo que falta.
set -eu

# 1. Esquema de la base de datos.
python -m alembic upgrade head

# 2. Catálogos compartidos de dispositivos y emuladores. No carga juegos de ejemplo ni el usuario
#    de desarrollo, ni llama a RetroAchievements: el catálogo real se importa a mano.
python -m app.seeds

# 3. La API. `exec` hace que Uvicorn reciba las señales de Render.
#    --no-access-log: su registro de accesos guardaría IP:puerto de cada visitante.
#    --forwarded-allow-ips: solo se cree a X-Forwarded-For si la conexión viene de estas redes
#    privadas (el proxy de Render); nunca "*". Debe coincidir con FORWARDED_ALLOW_IPS de render.yaml.
exec python -m uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-10000}" \
  --no-access-log \
  --proxy-headers \
  --forwarded-allow-ips "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
