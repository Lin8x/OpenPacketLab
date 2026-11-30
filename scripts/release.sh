#!/usr/bin/env bash
# One command to ship a release:
#   ./scripts/release.sh            release the version in package.json (or the next patch if it's already out)
#   ./scripts/release.sh 1.2.0      release a specific version (or: patch, minor, major)
#
# It commits any pending changes (such as the public key files keys.sh writes), updates main,
# installs dependencies, runs every check, sets the version everywhere, dates CHANGELOG.md,
# commits, tags vX.Y.Z and pushes. It refuses to commit anything that looks like a private key. GitHub Actions then builds the macOS, Windows and
# Linux installers, the web zip and the multi-arch Docker image, and publishes the GitHub release.
# If the GitHub CLI (gh) is installed and signed in, this waits for that build and prints the link.
#
# Options:  --dry           do everything locally but don't push (prints how to push or undo)
#           --skip-checks   skip the type check, tests and builds
#           --no-wait       push and return without waiting for the build
source "$(dirname "$0")/_lib.sh"

target=""; dry=0; checks=1; wait=1
for a in "$@"; do
  case "$a" in
    --dry) dry=1 ;;
    --skip-checks) checks=0 ;;
    --no-wait) wait=0 ;;
    -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) die "Unknown option: $a" ;;
    *) target="$a" ;;
  esac
done

step "Preparing"
[[ "$(git rev-parse --abbrev-ref HEAD)" == main ]] || die "Switch to main first: git checkout main"
[[ -s docs/release-key.fingerprint ]] || die "There's no release key yet. Run ./scripts/keys.sh first."

# Commit whatever is pending in one go, unless something looks like a secret.
if [[ -n "$(git status --porcelain)" ]]; then
  changed="$(git status --porcelain --untracked-files=all | cut -c4- | sed 's/.* -> //')"
  secret_re='(\.(jks|keystore|p12|pfx|pem|key|env)$|private|secret|passphrase|password|\.gnupg|gnupg/)'
  bad="$(grep -Ei "$secret_re" <<<"$changed" | grep -v '^src-tauri/updater\.pub$' || true)"
  [[ -z "$bad" ]] || die "These look like private keys or secrets, so nothing was committed. Move them out of the repo:
$bad"
  echo "Committing your pending changes:"; sed 's/^/  /' <<<"$changed"
  run git add -A
  if git diff --cached --name-only | grep -qxE 'docs/release-key\.(asc|fingerprint)|docs/android-cert\.sha256|src-tauri/updater\.pub'; then
    msg="Publish the release public keys"
  else
    msg="Changes before the release"
  fi
  run git commit -q -m "$msg"
fi
run git pull --rebase --quiet origin main
run git fetch --tags --quiet origin

if [[ -z "$target" ]]; then
  cur="$(version)"
  if git rev-parse -q --verify "refs/tags/v$cur" >/dev/null; then target=patch; else target="$cur"; fi
fi

need_deps
(( checks )) && "$ROOT/scripts/check.sh"

step "Tagging"
args=("$target" --skip-checks --no-push)
run node scripts/opl.mjs release "${args[@]}"
v="$(version)"

if (( dry )); then
  warn "Dry run: v$v is committed and tagged locally only."
  echo "  Push it:  git push origin main v$v"
  echo "  Undo it:  git tag -d v$v && git reset --hard HEAD~1"
  exit 0
fi

step "Pushing"
run git push origin main "v$v"
repo="https://github.com/Lin8x/OpenPacketLab"
ok "Pushed v$v. GitHub Actions is building it now."

if (( wait )) && have gh && gh auth status >/dev/null 2>&1; then
  step "Waiting for the release build (Ctrl+C to stop waiting; the build keeps going)"
  run_id=""
  for _ in $(seq 1 30); do
    run_id="$(gh run list --workflow release.yml --branch "v$v" --limit 1 --json databaseId -q '.[0].databaseId' 2>/dev/null || true)"
    [[ -n "$run_id" ]] && break
    sleep 5
  done
  if [[ -n "$run_id" ]] && gh run watch "$run_id" --exit-status --interval 30; then
    ok "Release published: $repo/releases/tag/v$v"
    echo "  Docker:  docker pull ghcr.io/lin8x/openpacketlab:$v"
  else
    die "The release build failed or could not be followed: $repo/actions/workflows/release.yml"
  fi
else
  echo "  Follow the build: $repo/actions/workflows/release.yml"
  echo "  When it finishes: $repo/releases/tag/v$v"
fi
