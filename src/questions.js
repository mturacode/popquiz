import { mask, langOf } from './mask.js';

// Every answer is computed from the code. No model writes or grades a question.
const CMP = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
const clip = (s, n = 90) => { const t = s.trim().replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const uniq = (a) => [...new Set(a)];

export function rng(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
export const shuffle = (a, r) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };

function context(lines, at, hide) {
  const from = Math.max(0, at - 3), to = Math.min(lines.length, at + 3);
  return lines.slice(from, to).map((l, i) => ({ line: from + i + 1, text: from + i === at - 1 && hide ? hide : l }));
}

/** files: [{ file, source, added, removed, hunks }], callers: (name, file) => [paths] */
export function build(files, { callers = () => [], allFiles = [] } = {}) {
  const out = [];
  const changedConds = [];
  for (const f of files) {
    const lang = langOf(f.file);
    if (!lang || !f.source) continue;
    const raw = f.source.split('\n'), clean = mask(f.source, lang).split('\n');
    for (const { line } of f.added) {
      const text = raw[line - 1] ?? '', m = clean[line - 1] ?? '';

      // 1. What happens exactly on the boundary?
      const c = /([A-Za-z_$][\w$.]*(?:\(\))?) (<=|>=|<|>) (-?\d+(?:\.\d+)?|[A-Z][A-Z0-9_]{2,})(?![\w.$(])/.exec(m);
      if (c && !/\bfor\b|=>\s*$|\b(class|function|type|interface)\b/.test(m) && !/[+\-*/%]\s*$/.test(m.slice(0, c.index))) {
        const [, name, op, edge] = c, at = c.index + name.length + 1;
        out.push({ kind: 'boundary', weight: 5, file: f.file, line, code: context(raw, line, text.slice(0, at) + '▢' + text.slice(at + op.length)),
          ask: `${name} is exactly ${edge}. Is this comparison true or false?`, options: ['true', 'false'], answer: String(CMP[op](0, 0)), why: `The code says ${name} ${op} ${edge}.` });
      }

      // 2. What makes this error happen?
      const cond = lang === 'py' ? /^\s*(?:el)?if (.+):\s*$/.exec(text) : /^\s*(?:\}\s*else\s+)?if\s*\((.+)\)\s*\{?\s*$/.exec(text) ?? (lang === 'go' ? /^\s*if (.+) \{\s*$/.exec(text) : null);
      const inline = lang === 'py' ? null : /^\s*if\s*\((.+?)\)\s*((?:return|throw)\b.*)$/.exec(text);
      const guard = inline ? { cond: inline[1], then: inline[2], at: line } : cond ? { cond: cond[1], then: raw[line] ?? '', at: line + 1 } : null;
      if (guard && balanced(guard.cond)) {
        changedConds.push(guard.cond);
        const thrown = /(?:throw|raise)\b.*?(["'`])(.{4,}?)\1/.exec(guard.then), ret = /^\s*return\s+(.+?);?\s*$/.exec(guard.then);
        if (thrown || ret) out.push({ kind: 'guard', weight: 4, file: f.file, line, code: null, pool: 'cond',
          ask: thrown ? `When does ${f.file} fail with "${clip(thrown[2], 60)}"?` : `When does this code return early with ${clip(ret[1], 50)}?`,
          answer: clip(guard.cond), why: `Line ${line}: ${clip(text, 110)}` });
      }
    }

    // 3. What was this value before?
    for (const h of f.hunks) {
      if (h.added.length !== h.removed.length) continue;
      h.removed.forEach((before, i) => {
        const after = h.added[i];
        const a = /^\s*(?:export\s+)?(?:const|let|var|static|final|private|public)?\s*([\w$.]+)\s*[:=]\s*(-?\d[\d_]*(?:\.\d+)?|true|false|True|False)\b\s*[,;]?\s*(?:(?:\/\/|#).*)?$/;
        const x = a.exec(before), y = a.exec(after.text);
        if (!x || !y || x[1] !== y[1] || x[2] === y[2]) return;
        const n = Number(x[2].replace(/_/g, ''));
        const options = Number.isNaN(n) ? ['true', 'false'].map((v) => (/^[A-Z]/.test(x[2]) ? v[0].toUpperCase() + v.slice(1) : v)) : uniq([x[2], y[2], String(n * 2 || 1), String(n + 1)]).slice(0, 4);
        out.push({ kind: 'before', weight: 3, file: f.file, line: after.line, code: context(raw, after.line), ask: `${x[1]} is now ${y[2]}. What was it before this change?`, options, answer: x[2], why: `${x[1]} went from ${x[2]} to ${y[2]}.` });
      });
    }

    // 4. Who else feels this change?
    const fn = lang === 'py' ? /^\s*(?:async\s+)?def\s+(\w+)/ : lang === 'go' ? /^func\s+(?:\([^)]*\)\s*)?(\w+)/ : lang === 'rs' ? /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/ : /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*(\w+)|const\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>)/;
    const touched = new Set();
    for (const { line } of f.added) {
      for (let k = line; k > 0; k--) { const m = fn.exec(clean[k - 1] ?? ''); if (m) { touched.add(m[1] ?? m[2]); break; } }
    }
    for (const name of touched) {
      if (!name || name.length < 4) continue;
      const users = callers(name, f.file);
      const others = allFiles.filter((p) => p !== f.file && !users.includes(p) && langOf(p) === lang);
      if (users.length && others.length >= 2) out.push({ kind: 'reach', weight: 4, file: f.file, line: 0, code: null, ask: `You changed ${name}() in ${f.file}. Which of these files also uses it?`, answer: users[0], decoys: others, why: `${name} appears in ${users.slice(0, 4).join(', ')}${users.length > 4 ? ` and ${users.length - 4} more` : ''}.` });
    }
  }

  // 5. Which package did this bring in?
  const pkg = files.find((f) => f.file.endsWith('package.json') && f.source);
  if (pkg) {
    try {
      const j = JSON.parse(pkg.source), deps = { ...j.dependencies, ...j.devDependencies };
      const name = (t) => /^\s*"([^"]+)"\s*:/.exec(t)?.[1];
      const gone = pkg.removed.map(name);
      const added = pkg.added.map((a) => name(a.text)).filter((n) => n && deps[n] && !gone.includes(n));
      const old = Object.keys(deps).filter((d) => !added.includes(d));
      if (added.length && old.length >= 2) out.push({ kind: 'dependency', weight: 5, file: pkg.file, line: 0, code: null, ask: 'Which package does this change add?', answer: added[0], decoys: old, why: `${added.join(', ')} ${added.length > 1 ? 'are' : 'is'} new in ${pkg.file}.` });
    } catch { /* not valid JSON right now */ }
  }
  return { questions: out, conditions: uniq(changedConds.map((c) => clip(c))) };
}
const balanced = (s) => { let d = 0; for (const c of s) { if (c === '(') d++; if (c === ')' && --d < 0) return false; } return d === 0; };

/** Picks n questions, preferring different kinds and different files. */
export function choose({ questions, conditions }, n, seed) {
  const r = rng(seed), ready = [];
  for (const q of questions) {
    let options = q.options;
    if (!options) {
      const negated = q.pool === 'cond' ? [/^!\(?/.test(q.answer) ? q.answer.replace(/^!/, '') : `!(${q.answer})`] : [];
      const pool = q.pool === 'cond' ? [...negated, ...shuffle(conditions.filter((c) => c !== q.answer), r)] : shuffle(q.decoys, r);
      options = uniq([q.answer, ...pool]).slice(0, 4);
      if (options.length < (q.pool === 'cond' ? 3 : 2)) continue;
    }
    ready.push({ ...q, options: options.length === 2 && options.includes('true') ? options : shuffle(options, r) });
  }
  const used = { kind: {}, file: {} }, out = [];
  const pool = shuffle(ready, r);
  while (out.length < n && pool.length) {
    const score = (q) => q.weight - 3 * (used.kind[q.kind] ?? 0) - (used.file[q.file] ?? 0);
    pool.sort((a, b) => score(b) - score(a));
    const q = pool.shift();
    used.kind[q.kind] = (used.kind[q.kind] ?? 0) + 1; used.file[q.file] = (used.file[q.file] ?? 0) + 1;
    const { pool: _p, decoys: _d, weight: _w, ...clean } = q;
    out.push(clean);
  }
  return out;
}
