#!/usr/bin/env bash
# Read-only overview of where things stand: your checkout, main on GitHub, the latest release
# (and whether all its files are attached) and what's waiting to be released. Changes nothing.
#   ./scripts/status.sh              fetch, then show everything
#   ./scripts/status.sh --no-fetch   work offline from what was last fetched
#   ./scripts/status.sh --json       machine-readable output
# Uses gh when it's signed in, otherwise the public GitHub API (GITHUB_TOKEN is used if set).
source "$(dirname "$0")/_lib.sh"
exec node scripts/status.mjs "$@"
