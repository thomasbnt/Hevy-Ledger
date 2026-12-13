#!/usr/bin/env node
// Hevy -> SQLite sync (read-only on Hevy: GET only).
// Usage: node --env-file=.env sync.mjs [--full]
// API key: env HEVY_API_KEY only (never logged, never stored).
import { DatabaseSync } from 'node:sqlite';

const FULL = process.argv.includes('--full');
const DB_PATH = process.env.HEVY_DB ?? 'data/hevy.db';
const BASE = 'https://api.hevyapp.com/v1';
const key = process.env.HEVY_API_KEY;
if (!key) { console.error("HEVY_API_KEY missing from the environment"); process.exit(1); }

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, title TEXT, type TEXT, primary_muscle TEXT, secondary_muscles TEXT, equipment TEXT, is_custom INTEGER);
CREATE TABLE IF NOT EXISTS workouts (id TEXT PRIMARY KEY, title TEXT, description TEXT, start_time TEXT, end_time TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS sets (workout_id TEXT, ex_idx INTEGER, set_idx INTEGER, template_id TEXT, type TEXT, weight_kg REAL, reps INTEGER, distance_m REAL, duration_s REAL, custom_metric REAL, rpe REAL, PRIMARY KEY (workout_id, ex_idx, set_idx));
CREATE INDEX IF NOT EXISTS sets_tpl ON sets(template_id);
CREATE TABLE IF NOT EXISTS body (date TEXT PRIMARY KEY, weight_kg REAL, fat_percent REAL, lean_mass_kg REAL, raw TEXT);
`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(path, params = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { 'api-key': key } });
    if (res.status === 429) { const w = 60_000 * 2 ** attempt; console.error(`429, waiting ${w / 1000}s`); await sleep(w); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
    return JSON.parse(text);
  }
  throw new Error('429 persists');
}
async function* pages(path, field, pageSize, params = {}) {
  let page = 1, count = 1;
  do {
    const r = await get(path, { ...params, page, pageSize });
    count = r.page_count ?? 1;
    yield* r[field] ?? [];
    page++;
    await sleep(250);
  } while (page <= count);
}

const upTpl = db.prepare('INSERT OR REPLACE INTO templates VALUES (?,?,?,?,?,?,?)');
const delSets = db.prepare('DELETE FROM sets WHERE workout_id = ?');
const delW = db.prepare('DELETE FROM workouts WHERE id = ?');
const upW = db.prepare('INSERT OR REPLACE INTO workouts VALUES (?,?,?,?,?,?)');
const upS = db.prepare('INSERT OR REPLACE INTO sets VALUES (?,?,?,?,?,?,?,?,?,?,?)');
const upB = db.prepare('INSERT OR REPLACE INTO body VALUES (?,?,?,?,?)');
const getMeta = db.prepare('SELECT v FROM meta WHERE k = ?');
const setMeta = db.prepare('INSERT OR REPLACE INTO meta VALUES (?,?)');

function saveWorkout(w) {
  db.exec('BEGIN');
  try {
    delSets.run(w.id);
    upW.run(w.id, w.title, w.description ?? null, w.start_time, w.end_time, w.updated_at ?? null);
    for (const e of w.exercises ?? []) for (const s of e.sets ?? [])
      upS.run(w.id, e.index, s.index, e.exercise_template_id, s.type, s.weight_kg ?? null, s.reps ?? null, s.distance_meters ?? null, s.duration_seconds ?? null, s.custom_metric ?? null, s.rpe ?? null);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const startedAt = new Date().toISOString();

let nT = 0;
for await (const t of pages('/exercise_templates', 'exercise_templates', 100)) {
  upTpl.run(t.id, t.title, t.type, t.primary_muscle_group, JSON.stringify(t.secondary_muscle_groups ?? []), t.equipment ?? null, t.is_custom ? 1 : 0); nT++;
}

const since = FULL ? null : getMeta.get('last_sync')?.v;
let nW = 0, nD = 0;
if (since) {
  for await (const ev of pages('/workouts/events', 'events', 10, { since })) {
    if (ev.type === 'deleted') { delSets.run(ev.id); delW.run(ev.id); nD++; }
    else { saveWorkout(ev.workout); nW++; }
  }
} else {
  for await (const w of pages('/workouts', 'workouts', 10)) { saveWorkout(w); nW++; }
}

let nB = 0;
for await (const b of pages('/body_measurements', 'body_measurements', 10)) {
  upB.run(b.date, b.weight_kg ?? null, b.fat_percent ?? null, b.lean_mass_kg ?? null, JSON.stringify(b)); nB++;
}

setMeta.run('last_sync', startedAt);
console.log(`sync ${since ? 'incremental since ' + since : 'full'}: ${nT} templates, ${nW} workouts written, ${nD} deleted, ${nB} body measurements`);
