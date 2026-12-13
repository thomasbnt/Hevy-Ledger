#!/bin/sh
# Incremental Hevy sync, called by cron. Log: data/sync.log (never contains the API key).
cd "$(dirname "$0")" || exit 1
# cron has a minimal PATH: load nvm when present (Node 24 or later required)
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
mkdir -p data
{ printf '%s ' "$(date -Is)"; node --no-warnings --env-file=.env sync.mjs; } >> data/sync.log 2>&1
