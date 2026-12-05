#!/usr/bin/env bash
# Copia os templates de testes de front-end para um projeto, sem sobrescrever arquivos existentes.
# Uso: init_project.sh <diretorio-do-projeto>
set -euo pipefail

DEST="${1:-}"
if [ -z "$DEST" ]; then
  echo "Uso: $0 <diretorio-do-projeto>" >&2
  exit 1
fi

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../assets" && pwd)"
mkdir -p "$DEST/tests" "$DEST/pages"

copy_if_missing() {
  local from="$1" to="$2"
  if [ -e "$to" ]; then
    echo "mantido (já existe): $to"
  else
    cp "$from" "$to"
    echo "criado: $to"
  fi
}

copy_if_missing "$SRC/playwright.config.ts"   "$DEST/playwright.config.ts"
copy_if_missing "$SRC/tests/auth.setup.ts"    "$DEST/tests/auth.setup.ts"
copy_if_missing "$SRC/tests/example.spec.ts"  "$DEST/tests/example.spec.ts"
copy_if_missing "$SRC/pages/LoginPage.ts"     "$DEST/pages/LoginPage.ts"
copy_if_missing "$SRC/.env.example"           "$DEST/.env.example"

# Garante que sessão e segredos não vão para o Git.
touch "$DEST/.gitignore"
for entry in ".env" ".auth/" "test-results/" "playwright-report/"; do
  grep -qxF "$entry" "$DEST/.gitignore" || echo "$entry" >> "$DEST/.gitignore"
done

cat <<MSG

Próximos passos (no diretório $DEST):
  npm init -y                                  # se ainda não houver package.json
  npm i -D @playwright/test dotenv
  npx playwright install --with-deps chromium
  cp .env.example .env                         # e preencha
  npx playwright test
MSG
