#!/usr/bin/env bash
# One command to ship a release:
#   ./scripts/release.sh            release the version in package.json (or the next patch if it's already out)
#   ./scripts/release.sh 1.2.0      release a specific version (or: patch, minor, major)
#
# It refuses on a branch other than main or with uncommitted changes, fast-forwards main
# (git pull --ff-only; it stops if that fails, and never merges, resets or forces), installs dependencies, runs every check, sets the
# version everywhere, dates CHANGELOG.md, commits, tags vX.Y.Z (signed if git has a signing key)
# and pushes. GitHub Actions then builds the macOS, Windows and
# Linux installers, the web zip and the multi-arch Docker image, and publishes the GitHub release.
# If the GitHub CLI (gh) is installed and signed in, this waits for that build and prints the link.
# At the end it runs ./scripts/status.sh to show local, main and the release side by side.
#
# Options:  --dry           do everything locally but don't push (prints how to push or undo)
#           --skip-checks   skip the type check, tests and builds
#           --no-wait       push and return without waiting for the build
#           --ci            don't build or tag here: ask GitHub Actions to do the whole release
#                           (the Start release workflow; needs gh signed in). The tag is unsigned.
source "$(dirname "$0")/_lib.sh"

target=""; dry=0; checks=1; wait=1; ci=0
for a in "$@"; do
  case "$a" in
    --dry) dry=1 ;;
    --skip-checks) checks=0 ;;
    --no-wait) wait=0 ;;
    --ci) ci=1 ;;
    -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) die "Unknown option: $a" ;;
    *) target="$a" ;;
  esac
done

repo="https://github.com/Lin8x/OpenPacketLab"
if (( ci )); then
  have gh || die "--ci needs the GitHub CLI: https://cli.github.com (then: gh auth login)"
  step "Asking GitHub Actions to release ${target:-the next version}"
  run gh workflow run start-release.yml --repo Lin8x/OpenPacketLab -f version="${target:-patch}"
  ok "Started. It waits for CI on main, then bumps, tags and builds."
  echo "  Follow it: $repo/actions/workflows/start-release.yml"
  exit 0
fi

step "Preparing"
[[ "$(git rev-parse --abbrev-ref HEAD)" == main ]] || die "Switch to main first: git checkout main"
[[ -s docs/release-key.fingerprint ]] || die "There's no release key yet. Run ./scripts/keys.sh first."

# Never release half-finished work, and never merge, reset or force anything to get up to date.
if [[ -n "$(git status --porcelain)" ]]; then
  die "You have uncommitted changes. Commit or stash them, then run this again:
$(git status --short | sed 's/^/  /')"
fi
echo "${D}\$ git pull --ff-only origin main${N}"
if ! git -c advice.diverging=false pull --ff-only --quiet origin main; then
  die "Couldn't fast-forward main to origin/main, so nothing was changed.
  Your main and GitHub's main have different commits (or the pull hit a conflict).
  See what differs:  git log --oneline --left-right main...origin/main
  Then bring them together yourself (for example git pull --rebase), and run this again."
fi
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
  echo; "$ROOT/scripts/status.sh" --no-fetch || true
  exit 0
fi

step "Pushing"
run git push --atomic origin main "v$v"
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
    "$ROOT/scripts/status.sh" || true
    die "The release build failed or could not be followed: $repo/actions/workflows/release.yml"
  fi
else
  echo "  Follow the build: $repo/actions/workflows/release.yml"
  echo "  When it finishes: $repo/releases/tag/v$v"
fi

step "Status"
"$ROOT/scripts/status.sh" || true
