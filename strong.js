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
    const out = new Map();
    for (const r of rows) {
      const when = (r[D] || '').trim(), day = when.slice(0, 10);
      if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
      if (!out.has(when)) out.set(when, { key: when, date: day, name: N < 0 ? '' : r[N], ex: {} });
      if (/rest|note|^w$/i.test(S < 0 ? '' : (r[S] || '').trim())) continue; // rest timers, notes, warm-ups
      const reps = num(r[R]); if (!reps) continue;
      let kg = W < 0 ? 0 : num(r[W]);
      if (lbHead || (U >= 0 && /lb/i.test(r[U]))) kg *= 0.45359237;
      const e1 = reps === 1 ? kg : kg * (1 + reps / 30); // Epley estimated one-rep max
      const ex = out.get(when).ex, name = r[E].trim(), cur = ex[name];
      const set = [Math.round(kg * 10) / 10, reps, Math.round(e1 * 10) / 10];
      // On assisted lifts the weight is help, so the best set is the one with the least of it.
      const gain = /assisted/i.test(name) ? (cur ? cur[0] - set[0] : 1) : (cur ? set[2] - cur[2] : 1);
      if (gain > 0 || (gain === 0 && reps > cur[1])) ex[name] = set;
    }
    return [...out.values()];
  }
  root.parseStrong = parseStrong;
  if (typeof module !== 'undefined') module.exports = { parseStrong, parseCSV };
})(typeof window !== 'undefined' ? window : globalThis);
