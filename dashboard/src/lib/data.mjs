// Read-only SQLite access + metrics. Local use only.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const TZ = 'Europe/Paris';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const localDay = (iso) => dayFmt.format(new Date(iso)); // YYYY-MM-DD

export function weekStart(day) { // Monday of the ISO week, YYYY-MM-DD
  const d = new Date(day + 'T00:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
export const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Epley: 1RM = w * (1 + reps/30). Estimate only, reps capped at 12 to limit error.
export const epley = (w, r) => (r === 1 ? w : w * (1 + r / 30));

// muscle groups shown (others folded into "autres")
export const GROUPS = [
  ['chest', 'Chest'], ['back', 'Back'], ['biceps', 'Biceps'], ['triceps', 'Triceps'], ['abdominals', 'Abs'], ['other', 'Other'],
];
const groupOf = (m) => (m === 'lats' || m === 'upper_back' ? 'back' : GROUPS.some(([k]) => k === m) ? m : 'other');

// period selector: months back from today (local day); null = all data
export const PERIODS = [['1m', '1 month', 1], ['3m', '3 months', 3], ['6m', '6 months', 6], ['all', 'All', null]];
export const DEFAULT_PERIOD = '1m';
export function periodStart(key, today = localDay(new Date().toISOString())) {
  const m = PERIODS.find(([k]) => k === key)?.[2];
  if (!m) return null;
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - m);
  return d.toISOString().slice(0, 10);
}

export function load(path = process.env.HEVY_DB ?? 'data/hevy.db', period = DEFAULT_PERIOD) {
  const since = periodStart(period);
  const db = new DatabaseSync(path, { readOnly: true });
  const rows = db.prepare(`
    SELECT s.workout_id, w.start_time, w.end_time, s.template_id, t.title, t.type AS ttype, t.primary_muscle,
           s.type, s.weight_kg, s.reps, s.duration_s
    FROM sets s JOIN workouts w ON w.id = s.workout_id JOIN templates t ON t.id = s.template_id
    ORDER BY w.start_time`).all();
  const body = db.prepare('SELECT date, weight_kg FROM body WHERE weight_kg IS NOT NULL ORDER BY date').all();
  const workouts = db.prepare('SELECT id, start_time, end_time FROM workouts ORDER BY start_time').all();
  const last = db.prepare("SELECT v FROM meta WHERE k='last_sync'").get()?.v ?? null;
  db.close();

  // strength sets usable for volume / 1RM: weight x reps, not warmup, not assisted (assist weight is not a load)
  const strength = rows.filter((r) => r.type !== 'warmup' && r.weight_kg > 0 && r.reps > 0 && r.ttype === 'weight_reps')
    .map((r) => ({ ...r, day: localDay(r.start_time), e1rm: epley(r.weight_kg, Math.min(r.reps, 12)) }));

  // weekly volume per group (kg)
  const weeks = new Map();
  const win = since ? strength.filter((r) => r.day >= since) : strength;
  for (const r of win) {
    const wk = weekStart(r.day);
    const o = weeks.get(wk) ?? Object.fromEntries(GROUPS.map(([k]) => [k, 0]));
    o[groupOf(r.primary_muscle)] += r.weight_kg * r.reps;
    weeks.set(wk, o);
  }
  const weekly = [...weeks.entries()].sort().map(([week, v]) => ({ week, ...v }));

  // per exercise: best e1RM per day, PRs
  const buildEx = (list) => {
  const ex = new Map();
  for (const r of list) {
    const e = ex.get(r.template_id) ?? { id: r.template_id, title: r.title, sets: 0, byDay: new Map(), maxW: null, maxE: null };
    e.sets++;
    const d = e.byDay.get(r.day);
    if (!d || r.e1rm > d.e1rm) e.byDay.set(r.day, { day: r.day, e1rm: r.e1rm, w: r.weight_kg, reps: r.reps });
    if (!e.maxW || r.weight_kg > e.maxW.w || (r.weight_kg === e.maxW.w && r.reps > e.maxW.reps)) e.maxW = { w: r.weight_kg, reps: r.reps, day: r.day };
    if (!e.maxE || r.e1rm > e.maxE.e1rm) e.maxE = { e1rm: r.e1rm, w: r.weight_kg, reps: r.reps, day: r.day };
    ex.set(r.template_id, e);
  }
  return [...ex.values()].map((e) => ({ ...e, series: [...e.byDay.values()].sort((a, b) => a.day.localeCompare(b.day)) }))
    .sort((a, b) => b.sets - a.sets);
  };
  const exercises = buildEx(strength); // all-time: records, mini charts
  // windowed: trends, global index. Anchor = each exercise's last session before the window,
  // so an exercise done once in the window can still be compared to where it stood before.
  let anchor = [];
  if (since) {
    const lastBefore = new Map();
    for (const r of strength) if (r.day < since && (lastBefore.get(r.template_id) ?? '') < r.day) lastBefore.set(r.template_id, r.day);
    anchor = strength.filter((r) => lastBefore.get(r.template_id) === r.day);
  }
  const exW = since ? buildEx([...anchor, ...win]) : exercises;

  // regularity: workouts per day (local) + sets per day
  const perDay = new Map();
  for (const w of workouts) { const d = localDay(w.start_time); perDay.set(d, (perDay.get(d) ?? 0) + 1); }

  const setsPerDay = new Map();
  for (const r of rows) { const dd = localDay(r.start_time); setsPerDay.set(dd, (setsPerDay.get(dd) ?? 0) + 1); }

  // ---- trends (regression / improvement). Method, shown in the UI:
  // exercise change % = mean best-1RM of last 2 sessions vs first 2 sessions (>= 4 sessions),
  // or last vs first session (2 to 3 sessions). Exercises with 1 session are ignored.
  const DEAD = 2; // +-2 % = stable
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const trends = [];
  for (const e of exW) {
    const v = e.series.map((p) => p.e1rm);
    if (v.length < 2) continue;
    const k = v.length >= 4 ? 2 : 1;
    const a = mean(v.slice(0, k)), b = mean(v.slice(-k));
    const pct = ((b - a) / a) * 100;
    trends.push({ title: e.title, sessions: v.length, from: a, to: b, pct, state: pct > DEAD ? 'up' : pct < -DEAD ? 'down' : 'flat', start: e.series[0].day, end: e.series.at(-1).day });
  }
  trends.sort((x, y) => y.pct - x.pct);
  const sorted = trends.map((t) => t.pct).sort((x, y) => x - y);
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
  const wk = weekly.map((r) => GROUPS.reduce((acc, [kk]) => acc + r[kk], 0)).filter((x) => x > 0);
  const nW = Math.min(4, Math.floor(wk.length / 2));
  const volTrend = nW >= 1 ? { first: mean(wk.slice(0, nW)), last: mean(wk.slice(-nW)), n: nW } : null;
  if (volTrend) volTrend.pct = ((volTrend.last - volTrend.first) / volTrend.first) * 100;
  // global index: 100 = each exercise's own starting level; monthly median of all session points
  const byMonth = new Map();
  for (const e of exW) {
    if (e.series.length < 2) continue;
    const k0 = e.series.length >= 4 ? 2 : 1;
    const base = mean(e.series.slice(0, k0).map((p) => p.e1rm));
    for (const p of e.series) { const m = p.day.slice(0, 7); (byMonth.get(m) ?? byMonth.set(m, []).get(m)).push((p.e1rm / base) * 100); }
  }
  const med1 = (a) => { const x = [...a].sort((u, v) => u - v); const n = x.length; return n % 2 ? x[(n - 1) / 2] : (x[n / 2 - 1] + x[n / 2]) / 2; };
  const indexSeries = [...byMonth.entries()].sort().map(([month, v]) => ({ month, idx: med1(v), n: v.length }));
  const counts = { up: trends.filter((t) => t.state === 'up').length, flat: trends.filter((t) => t.state === 'flat').length, down: trends.filter((t) => t.state === 'down').length };

  // ---- key stats over the window (all data when period = all)
  const today = localDay(new Date().toISOString());
  const wDays = [...new Set(workouts.map((w) => localDay(w.start_time)))].sort();
  const inWin = since ? wDays.filter((x) => x >= since) : wDays;
  const spanDays = Math.max(7, Math.round((new Date(today) - new Date(since ?? wDays[0])) / 864e5));
  let longestGap = 0;
  for (let i = 1; i < inWin.length; i++) longestGap = Math.max(longestGap, Math.round((new Date(inWin[i]) - new Date(inWin[i - 1])) / 864e5));
  const volWin = win.reduce((a, r) => a + r.weight_kg * r.reps, 0);
  const bestBefore = new Map();
  if (since) for (const r of strength) if (r.day < since) bestBefore.set(r.template_id, Math.max(bestBefore.get(r.template_id) ?? 0, r.e1rm));
  const prsBeaten = since ? [...new Set(win.filter((r) => bestBefore.has(r.template_id) && r.e1rm > bestBefore.get(r.template_id)).map((r) => r.title))] : null;
  // current form: latest session best 1RM vs all-time best, per exercise (>= 2 sessions)
  const form = exercises.filter((e) => e.series.length >= 2).map((e) => {
    const lastP = e.series.at(-1);
    return { title: e.title, last: lastP.e1rm, best: e.maxE.e1rm, pct: (lastP.e1rm / e.maxE.e1rm - 1) * 100, day: lastP.day };
  }).sort((a, b) => a.pct - b.pct);
  const benchE = exercises.find((e) => e.title === 'Bench Press (Barbell)');
  const bwLast = body.at(-1);
  const stats = {
    sessions: inWin.length, perWeek: inWin.length / (spanDays / 7), sinceLast: Math.round((new Date(today) - new Date(wDays.at(-1))) / 864e5),
    longestGap, volume: volWin, sets: win.length, avgVol: inWin.length ? volWin / inWin.length : 0, prsBeaten, form,
    rel: benchE && bwLast ? { e1rm: benchE.maxE.e1rm, kg: bwLast.weight_kg, ratio: benchE.maxE.e1rm / bwLast.weight_kg, date: bwLast.date } : null,
  };

  return { stats, weekly, exercises, perDay, setsPerDay, body, workouts, last, nSets: rows.length, trends, median, volTrend, counts, DEAD, indexSeries, period, since };
}
