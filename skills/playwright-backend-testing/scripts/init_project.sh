#!/usr/bin/env bash
# Copia os templates de testes de API para um projeto, sem sobrescrever arquivos existentes.
# Uso: init_project.sh <diretorio-do-projeto>
set -euo pipefail

DEST="${1:-}"
if [ -z "$DEST" ]; then
  echo "Uso: $0 <diretorio-do-projeto>" >&2
  exit 1
fi

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../assets" && pwd)"
mkdir -p "$DEST/tests" "$DEST/fixtures"

copy_if_missing() {
  local from="$1" to="$2"
  if [ -e "$to" ]; then
    echo "mantido (já existe): $to"
  else
    cp "$from" "$to"
    echo "criado: $to"
  fi
}

copy_if_missing "$SRC/playwright.config.ts"          "$DEST/playwright.config.ts"
copy_if_missing "$SRC/fixtures/api.ts"               "$DEST/fixtures/api.ts"
copy_if_missing "$SRC/tests/users.crud.spec.ts"      "$DEST/tests/users.crud.spec.ts"
copy_if_missing "$SRC/tests/auth.negative.spec.ts"   "$DEST/tests/auth.negative.spec.ts"
copy_if_missing "$SRC/.env.example"                  "$DEST/.env.example"

touch "$DEST/.gitignore"
for entry in ".env" ".auth/" "test-results/" "playwright-report/"; do
  grep -qxF "$entry" "$DEST/.gitignore" || echo "$entry" >> "$DEST/.gitignore"
done

cat <<MSG

Próximos passos (no diretório $DEST):
  npm init -y                                  # se ainda não houver package.json
  npm i -D @playwright/test dotenv zod
  cp .env.example .env                         # e preencha (não precisa instalar navegadores)
  npx playwright test
MSG
