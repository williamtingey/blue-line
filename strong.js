// Reads a CSV exported from the Strong app and returns one record per workout.
// Strong has used comma and semicolon files and slightly different headers, so columns are found by name.
(function (root) {
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0];
    const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim()));
  }
  function parseStrong(text) {
    const rows = parseCSV(text), head = (rows.shift() || []).map(h => h.trim().toLowerCase());
    const col = n => head.findIndex(h => h === n || h.startsWith(n + ' ('));
    const D = col('date'), N = col('workout name'), E = col('exercise name'), S = col('set order'), W = col('weight'), R = col('reps'), U = col('weight unit');
    if (D < 0 || E < 0 || R < 0) throw new Error('This doesn\'t look like a Strong export. It needs Date, Exercise Name and Reps columns.');
    const lbHead = W >= 0 && /lb/.test(head[W]);
    const num = x => parseFloat(String(x || '').replace(',', '.')) || 0;
    const SEC = col('seconds'), out = new Map();
    for (const r of rows) {
      const when = (r[D] || '').trim(), day = when.slice(0, 10), n = (r[E] || '').trim();
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || !n) continue;
      if (!out.has(when)) out.set(when, { key: when, date: day, name: N < 0 ? '' : r[N], full: [], rest: {} });
      const w = out.get(when), kind = (S < 0 ? '' : (r[S] || '').trim());
      if (/rest/i.test(kind)) { const s = num(r[SEC]); if (s >= 10 && s <= 900) w.rest[n] = s; continue; }
      if (/note/i.test(kind)) continue;
      const reps = num(r[R]); if (!reps) continue;
      let kg = W < 0 ? 0 : num(r[W]);
      if (lbHead || (U >= 0 && /lb/i.test(r[U]))) kg *= 0.45359237;
      let ex = w.full.find(x => x[0] === n); if (!ex) w.full.push(ex = [n, []]);
      const set = [Math.round(kg * 100) / 100, reps]; if (/^[wdf]$/i.test(kind)) set.push(kind.toUpperCase());
      ex[1].push(set);
    }
    for (const w of out.values()) w.ex = bestSets(w.full);
    return [...out.values()];
  }
  // full: [[exercise, [[kg, reps, type?], ...]], ...] -> { exercise: [kg, reps, estimated one-rep max] }
  function bestSets(full) {
    const ex = {};
    for (const [n, sets] of full) for (const [kg, reps, type] of sets) {
      if (type === 'W' || !reps) continue;
      const set = [Math.round(kg * 10) / 10, reps, Math.round((reps === 1 ? kg : kg * (1 + reps / 30)) * 10) / 10], cur = ex[n]; // Epley
      // On assisted lifts the weight is help, so the best set is the one with the least of it.
      const gain = !cur ? 1 : /assisted/i.test(n) ? cur[0] - set[0] : set[2] - cur[2];
      if (gain > 0 || (gain === 0 && reps > cur[1])) ex[n] = set;
    }
    return ex;
  }
  // Writes the same CSV layout Strong exports, so your history can move to another app.
  function toCSV(workouts) {
    const q = x => '"' + String(x ?? '').replace(/"/g, '""') + '"', out = ['Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE'];
    for (const w of [...workouts].sort((a, b) => a.key < b.key ? -1 : 1)) for (const [n, sets, note] of w.full || Object.entries(w.ex).map(([n, s]) => [n, [s.slice(0, 2)]])) {
      let i = 0; for (const [kg, r, t] of sets) out.push([w.key, q(w.name), w.dur ? Math.round(w.dur / 60) + 'm' : '', q(n), t || ++i, kg, r, 0, 0, q(note), q(w.note), ''].join(','));
    }
    return out.join('\n');
  }
  root.parseStrong = parseStrong; root.bestSets = bestSets; root.toCSV = toCSV;
  if (typeof module !== 'undefined') module.exports = { parseStrong, parseCSV, bestSets, toCSV };
})(typeof window !== 'undefined' ? window : globalThis);
