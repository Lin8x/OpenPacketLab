#!/usr/bin/env bash
# Shared helpers for the dev scripts. Sourced, not run.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
  B=$'\e[1m'; D=$'\e[2m'; R=$'\e[31m'; G=$'\e[32m'; Y=$'\e[33m'; C=$'\e[34m'; N=$'\e[0m'
else
  B=; D=; R=; G=; Y=; C=; N=
fi
step() { echo "${C}›${N} ${B}$*${N}"; }
ok()   { echo "${G}✓${N} $*"; }
warn() { echo "${Y}•${N} $*"; }
die()  { echo "${R}✗${N} $*" >&2; exit 1; }
run()  { echo "${D}\$ $*${N}"; "$@"; }
have() { command -v "$1" >/dev/null 2>&1; }
# Installs npm packages when they're missing or package-lock.json changed since the last install.
need_deps() {
  local want have_hash=""
  want="$(node -e "process.stdout.write(require('crypto').createHash('sha256').update(require('fs').readFileSync('package-lock.json')).digest('hex'))")"
  [[ -f node_modules/.opl-lock-hash ]] && have_hash="$(cat node_modules/.opl-lock-hash)"
  if [[ ! -d node_modules || "$want" != "$have_hash" ]]; then
    run npm ci --no-audit --no-fund && printf '%s' "$want" > node_modules/.opl-lock-hash
  fi
}
version() { node -p "require('./package.json').version"; }
