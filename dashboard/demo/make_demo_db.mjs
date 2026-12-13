// Builds a synthetic SQLite database (fake data, fixed seed) to preview the dashboard.
// Usage: node demo/make_demo_db.mjs demo/demo.db
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';

const out = process.argv[2] ?? 'demo/demo.db';
rmSync(out, { force: true });
const db = new DatabaseSync(out);
db.exec(`
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE templates (id TEXT PRIMARY KEY, title TEXT, type TEXT, primary_muscle TEXT, secondary_muscles TEXT, equipment TEXT, is_custom INTEGER);
CREATE TABLE workouts (id TEXT PRIMARY KEY, title TEXT, description TEXT, start_time TEXT, end_time TEXT, updated_at TEXT);
CREATE TABLE sets (workout_id TEXT, ex_idx INTEGER, set_idx INTEGER, template_id TEXT, type TEXT, weight_kg REAL, reps INTEGER, distance_m REAL, duration_s REAL, custom_metric REAL, rpe REAL, PRIMARY KEY (workout_id, ex_idx, set_idx));
CREATE TABLE body (date TEXT PRIMARY KEY, weight_kg REAL, fat_percent REAL, lean_mass_kg REAL, raw TEXT);
`);

let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

// id, title, muscle, start kg, kg gained per week, reps
const EX = [
  ['bench', 'Bench Press (Barbell)', 'chest', 60, 0.55, 8],
  ['incline', 'Incline Dumbbell Press', 'chest', 22, 0.2, 10],
  ['row', 'Bent Over Row (Barbell)', 'upper_back', 55, 0.5, 8],
  ['pulldown', 'Lat Pulldown (Cable)', 'lats', 50, 0.35, 10],
  ['curl', 'Bicep Curl (Dumbbell)', 'biceps', 12, 0.1, 10],
  ['pushdown', 'Triceps Pushdown (Cable)', 'triceps', 25, 0.2, 12],
  ['squat', 'Squat (Barbell)', 'quadriceps', 80, 0.6, 6],
  ['ohp', 'Overhead Press (Barbell)', 'shoulders', 40, 0.3, 8],
];
const ins = db.prepare('INSERT INTO templates VALUES (?,?,?,?,?,?,0)');
for (const [id, t, m] of EX) ins.run(id, t, 'weight_reps', m, '[]', 'barbell');

const DAYS = [
  ['Push', ['bench', 'incline', 'ohp', 'pushdown']],
  ['Pull', ['row', 'pulldown', 'curl']],
  ['Legs', ['squat', 'row']],
];
// 26 full weeks starting on a Monday, so no week is partial
const start = new Date('2026-06-08T17:30:00Z');
const end = new Date('2026-12-05T18:00:00Z');
const w = db.prepare('INSERT INTO workouts VALUES (?,?,?,?,?,?)');
const s = db.prepare('INSERT INTO sets VALUES (?,?,?,?,?,?,?,NULL,NULL,NULL,NULL)');
const b = db.prepare('INSERT INTO body VALUES (?,?,NULL,NULL,NULL)');
let n = 0;
for (let week = 0; week < 26; week++) {
  [0, 2, 4].forEach((dow, di) => {
    rnd(); // keeps the sequence stable; no missed session in the demo
    const d = new Date(start); d.setUTCDate(d.getUTCDate() + week * 7 + dow);
    const [title, ids] = DAYS[di];
    const id = `demo-${n++}`;
    const e = new Date(d.getTime() + 65 * 60000);
    w.run(id, title, '', d.toISOString(), e.toISOString(), e.toISOString());
    ids.forEach((ex, xi) => {
      const [, , , kg0, gain, reps] = EX.find((x) => x[0] === ex);
      const kg = Math.round((kg0 + gain * week + (rnd() - 0.5) * 2) * 2) / 2;
      s.run(id, xi, 0, ex, 'warmup', Math.round(kg * 0.5 * 2) / 2, reps);
      for (let k = 1; k <= 3; k++) s.run(id, xi, k, ex, 'normal', kg, reps - (k === 3 ? 1 : 0));
    });
  });
  const d = new Date(start); d.setUTCDate(d.getUTCDate() + week * 7 + 1);
  b.run(d.toISOString().slice(0, 10), Math.round((82 - week * 0.08 + (rnd() - 0.5)) * 10) / 10);
}
db.prepare("INSERT INTO meta VALUES ('last_sync', ?)").run(end.toISOString());
db.close();
console.log(`${out}: ${n} demo workouts`);
