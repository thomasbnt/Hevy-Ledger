# Hevy Ledger

![Node](https://img.shields.io/badge/Node-%E2%89%A5%2024-5FA04E?logo=nodedotjs&logoColor=white)
![Astro](https://img.shields.io/badge/Astro-7-BC52EE?logo=astro&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![Hevy API](https://img.shields.io/badge/Hevy-API%20v1-E5322D)
![License](https://img.shields.io/badge/license-MIT-blue)
![Docker](https://img.shields.io/badge/Docker-compose-2496ED?logo=docker&logoColor=white)

A local [Hevy](https://www.hevyapp.com/) dashboard built with Astro: strength trend, volume, records and body weight, read from the public Hevy API.

![Hevy Ledger dashboard, shown with synthetic demo data](docs/screenshot.png)

_Screenshot with synthetic demo data (3 months period)._

> **Independent project.** Hevy Ledger is not affiliated with, operated, sponsored or endorsed by Hevy. It was imagined by a human and built with the help of AI.

Everything runs on your machine. The API key is read from an environment variable only. It is never written in code, logs or the database. The dashboard only reads from Hevy: it never writes.

## Structure

```text
Hevy-Ledger/
  docker-compose.yml    dashboard + scheduled sync services
  dashboard/
    src/                Astro page and computation (src/lib/data.mjs)
    sync.mjs            read-only sync into SQLite
    cron_sync.sh        cron wrapper for the sync
    Dockerfile
```

## Requirements

- Node 24 or later (built-in `node:sqlite` and `--env-file`), or Docker
- A Hevy Pro account: personal API keys require it
- A personal Hevy API key, see below

### Get your API key

1. Subscribe to Hevy Pro.
2. Sign in with that account on <https://developers.hevy.com/api-key>.
3. Create and copy your key. It acts as your account: never share it.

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

- Period selector (1 month by default, 3 months, 6 months, all), switched without a page reload, and a verdict: improving, stable or declining. If a period has no strength session, it shows the same result as a shorter one
- Overall strength curve and change by exercise
- Key figures: sessions per week, volume, gap since last session, records beaten, relative strength
- Current form: latest session of each exercise against its best
- Weekly volume per muscle group
- Estimated 1RM charts, personal records, body weight
- Glossary with tooltips
- Responsive layout with a burger menu on small screens

Cardio sessions (for example treadmill) are synced but not shown: they are excluded from strength and volume figures.

How it is computed:

- Estimated 1RM, Epley: `weight * (1 + min(reps, 12) / 30)`, reps capped at 12
- Change per exercise: mean of the best 1RM of the last 2 sessions vs the first 2 (4 sessions or more), otherwise last vs first
- On a period, each exercise is also compared with its last session before the period (anchor)
- Stable zone: plus or minus 2 %
- Overall verdict: median of the changes
- Volume: weight x reps, excluding warmups, assisted pull-ups and cardio

### Demo data

Preview the dashboard without a Hevy account, with fake data (fixed seed):

```bash
cd dashboard
node demo/make_demo_db.mjs demo/demo.db
HEVY_DB=demo/demo.db npm run dev
```

### Scheduled sync

`dashboard/cron_sync.sh` runs the incremental sync and appends to `dashboard/data/sync.log` (never the key). It finds Node 24 or later by itself: the newest nvm install, then the system Node. If none is found, it logs the error and exits with code 1. Crontab entry, every 3 days at 08:00:

```text
0 8 */3 * * /path/to/Hevy-Ledger/dashboard/cron_sync.sh
```

On WSL the cron daemon does not start by itself: `sudo service cron start`.

## Docker

```bash
cp .env.example .env   # then set HEVY_API_KEY (and optionally HEVY_LEDGER_PORT)
chmod 600 .env
docker compose up -d --build
```

- `dashboard`: serves http://127.0.0.1:4322/ (bound to localhost only, so it does not clash with `npm run dev` on 4321). Change the host port with `HEVY_LEDGER_PORT` in the root `.env`, or inline: `HEVY_LEDGER_PORT=4400 docker compose up -d`.
- `sync`: incremental read-only sync every 3 hours. It is the only service that gets `HEVY_API_KEY`, from the root `.env` through `env_file` at run time. The key is never copied into the image.
- The database lives in `dashboard/data/` (mounted volume, git-ignored).
- The container runs `astro dev`, since the app has no production adapter.

## Security

- The key lives only in `dashboard/.env`.
- Never put a key in code, logs or commits.
- Your synced data (`dashboard/data/`) is git-ignored.

## Sources

- Hevy API: <https://developers.hevy.com/> (schema: <https://developers.hevy.com/openapi.json>)

## License

MIT, see [LICENSE](LICENSE).
