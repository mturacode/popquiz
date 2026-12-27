import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changedFiles, git, isTest, pickBase } from './git.js';
import { build, choose } from './questions.js';

export function makeQuiz(root, { base, n = 3 } = {}) {
  const b = pickBase(root, base);
  const files = changedFiles(root, b.ref).filter((f) => !isTest(f.file) && !/(^|\/)(dist|build|vendor|node_modules)\//.test(f.file)).map((f) => {
    try { return { ...f, source: readFileSync(join(root, f.file), 'utf8') }; } catch { return { ...f, source: '' }; }
  });
  const callers = (name, self) => (git(root, ['grep', '-lwF', '--untracked', '-e', name], { allowFail: true }) ?? '').split('\n').filter((p) => p && p !== self && !isTest(p) && /\.(m?[jt]sx?|c[jt]s|py|go|rs|java|kt|cs|php|rb)$/.test(p));
  const allFiles = git(root, ['ls-files']).split('\n').filter((p) => p && !isTest(p));
  const seed = createHash('sha256').update(JSON.stringify(files.map((f) => [f.file, f.added, f.removed]))).digest('hex');
  return { base: b.label, id: seed.slice(0, 8), questions: choose(build(files, { callers, allFiles }), n, seed) };
}

export function markdown(q) {
  if (!q.questions.length) return '';
  const letter = (i) => 'ABCD'[i];
  const fence = (s) => '`'.repeat(Math.max(3, ...(s.match(/`+/g) ?? []).map((x) => x.length + 1)));
  const out = ['### Pop quiz: do you know what this change does?', ''];
  q.questions.forEach((x, i) => {
    out.push(`**${i + 1}. ${x.ask}**`, '');
    if (x.code) { const body = x.code.map((l) => l.text).join('\n'); out.push(`\`${x.file}\``, fence(body), body, fence(body), ''); }
    x.options.forEach((o, k) => out.push(`- ${letter(k)}. ${/`/.test(o) ? o : `\`${o}\``}`));
    out.push('', `<details><summary>Answer</summary>\n\n${letter(x.options.indexOf(x.answer))}. ${x.why}\n\n</details>`, '');
  });
  return out.join('\n');
}
