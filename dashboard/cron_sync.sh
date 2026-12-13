#!/bin/sh
# Incremental Hevy sync, called by cron. Log: data/sync.log (never contains the API key).
cd "$(dirname "$0")" || exit 1
mkdir -p data
# cron has a minimal PATH and runs under sh, where nvm cannot activate a version.
# Use the newest nvm-installed Node if any, then fall back to the system Node.
NVM_NODE=$(ls -d "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin 2>/dev/null | sort -V | tail -n 1)
[ -n "$NVM_NODE" ] && PATH="$NVM_NODE:$PATH"
PATH="$PATH:/usr/local/bin:/usr/bin:/opt/homebrew/bin:$HOME/.local/bin"
export PATH
if ! command -v node >/dev/null 2>&1; then
  printf '%s node not found in PATH (%s)\n' "$(date -Is)" "$PATH" >> data/sync.log
  exit 1
fi
if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  printf '%s Node 24 or later required, found %s\n' "$(date -Is)" "$(node -v)" >> data/sync.log
  exit 1
fi
{ printf '%s ' "$(date -Is)"; node --no-warnings --env-file=.env sync.mjs; } >> data/sync.log 2>&1
