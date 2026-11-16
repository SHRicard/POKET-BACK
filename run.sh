#!/usr/bin/env bash
# Levanta el backend (main-service) en modo desarrollo con recarga automática.
# Uso: bash run.sh
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .env ]; then
  echo "Falta el archivo .env (copia .env.example y complétalo)." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Instalando dependencias..."
  npm install
fi

exec npm run start:dev
