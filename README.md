# Hevy Ledger

![Node](https://img.shields.io/badge/Node-%E2%89%A5%2024-5FA04E?logo=nodedotjs&logoColor=white)
![Astro](https://img.shields.io/badge/Astro-7-BC52EE?logo=astro&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![Hevy API](https://img.shields.io/badge/Hevy-API%20v1-E5322D)
![License](https://img.shields.io/badge/license-MIT-blue)
![Local only](https://img.shields.io/badge/deployment-local%20only-555)

A local [Hevy](https://www.hevyapp.com/) dashboard built with Astro: strength trend, volume, records and body weight, read from the public Hevy API.

Everything runs on your machine. The API key is read from an environment variable only. It is never written in code, logs or the database. The dashboard only reads from Hevy: it never writes.

## Structure

```text
Hevy-Ledger/
  dashboard/    Astro dashboard + read-only sync into SQLite
```

## Requirements

- Node 24 or later (built-in `node:sqlite` and `--env-file`)
- A Hevy Pro account (the public API requires it)
- A Hevy API key (Hevy app, Settings, Developer)

Create `dashboard/.env` from the template and restrict it:

```bash
cp dashboard/.env.example dashboard/.env
chmod 600 dashboard/.env
# then set HEVY_API_KEY in dashboard/.env
```

`.env` is git-ignored.

## Dashboard (dashboard/)

Install and sync (read-only: nothing is written to Hevy):

```bash
cd dashboard
npm install
npm run sync        # incremental (events since last sync)
npm run sync:full   # full
npm run dev         # http://127.0.0.1:4321/
```

Data goes to `data/hevy.db` (SQLite, git-ignored): exercise templates, workouts, sets, body measurements. The server listens on 127.0.0.1 only. There is no deployable build: the app runs in `output: "server"` mode without an adapter.

Page content:

- Period selector (1 month by default, 3 months, 6 months, all) and a verdict: improving, stable or declining
- Overall strength curve and change by exercise
- Key figures: sessions per week, volume, gap since last session, records beaten, relative strength
- Current form: latest session of each exercise against its best
- Weekly volume per muscle group
- Estimated 1RM charts, personal records, body weight
- Glossary with tooltips

How it is computed:

- Estimated 1RM, Epley: `weight * (1 + min(reps, 12) / 30)`, reps capped at 12
- Change per exercise: mean of the best 1RM of the last 2 sessions vs the first 2 (4 sessions or more), otherwise last vs first
- On a period, each exercise is also compared with its last session before the period (anchor)
- Stable zone: plus or minus 2 %
- Overall verdict: median of the changes
- Volume: weight x reps, excluding warmups, assisted pull-ups and cardio

### Scheduled sync

`dashboard/cron_sync.sh` runs the incremental sync and appends to `dashboard/data/sync.log` (never the key). Crontab entry, every 3 days at 08:00:

```text
0 8 */3 * * /path/to/Hevy-Ledger/dashboard/cron_sync.sh
```

On WSL the cron daemon does not start by itself: `sudo service cron start`.

## Security

- The key lives only in `dashboard/.env`.
- Never put a key in code, logs or commits.
- Your synced data (`dashboard/data/`) is git-ignored.

## Sources

- Hevy API: <https://developers.hevy.com/> (schema: <https://developers.hevy.com/openapi.json>)

## License

MIT, see [LICENSE](LICENSE).
