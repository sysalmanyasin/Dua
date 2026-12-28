#!/usr/bin/env bash
# Stops a signing build unless it runs on main, or on a tag whose commit is already in main.
set -euo pipefail
case "${GITHUB_REF:-}" in
  refs/heads/main) exit 0 ;;
  refs/tags/*)
    if [ -n "${GITHUB_SHA:-}" ] && git merge-base --is-ancestor "$GITHUB_SHA" refs/remotes/origin/main; then exit 0; fi
    ;;
esac
echo "Signed builds run only from main, or from a tag on a commit that is in main (this run is on ${GITHUB_REF:-an unknown ref})." >&2
exit 1
