#!/usr/bin/env node
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import tty from 'node:tty';
import { git, repoRoot } from '../src/git.js';
import { makeQuiz, markdown } from '../src/quiz.js';
import { play } from '../src/play.js';

const HELP = `popquiz: three questions about the code you are about to ship

  popquiz [options]        ask about your changes
  popquiz install          ask before every git push
  popquiz uninstall

  --base <ref>     compare with this ref (default: uncommitted changes, else this branch, else the last commit)
  -n <count>       number of questions (default 3)
  --pass <count>   right answers needed (default: all but one)
  --md             print the quiz as Markdown, answers folded, for a pull request
  --json           print the quiz with answers as JSON
  -h, --help       -v, --version

Skip one push with POPQUIZ=off git push.
Exit codes: 0 passed or nothing to ask, 1 not passed, 2 could not run.`;
const MARK = '# installed by popquiz';
const die = (m) => { console.error(`popquiz: ${m}`); process.exit(2); };

let o, cmd;
try {
  const p = parseArgs({ allowPositionals: true, options: { base: { type: 'string' }, n: { type: 'string', short: 'n' }, pass: { type: 'string' }, md: { type: 'boolean' }, json: { type: 'boolean' }, hook: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
  o = p.values; cmd = p.positionals[0];
  if (p.positionals.length > 1 || (cmd && !['install', 'uninstall'].includes(cmd))) throw new Error(`unknown command "${p.positionals.join(' ')}"`);
  if (o.n !== undefined && !/^[1-9]\d?$/.test(o.n)) throw new Error('-n needs a number from 1 to 99');
  if (o.pass !== undefined && !/^\d+$/.test(o.pass)) throw new Error('--pass needs a whole number');
} catch (e) { die(e.message); }
if (o.help) { console.log(HELP); process.exit(0); }
if (o.version) { console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); process.exit(0); }
if (o.hook && /^(off|0|false|no)$/i.test(process.env.POPQUIZ ?? '')) process.exit(0);

try {
  const root = repoRoot(process.cwd());
  if (cmd) {
    const hook = resolve(root, git(root, ['rev-parse', '--git-path', 'hooks/pre-push']).trim());
    const mine = existsSync(hook) && readFileSync(hook, 'utf8').includes(MARK);
    if (cmd === 'install') {
      if (existsSync(hook) && !mine) die(`${hook} already exists. Add this line to it yourself:\n  popquiz --hook || exit 1`);
      const self = fileURLToPath(import.meta.url).replaceAll("'", "'\\''");
      mkdirSync(dirname(hook), { recursive: true });
      writeFileSync(hook, `#!/bin/sh\n${MARK}\nif [ -f '${self}' ]; then node '${self}' --hook\nelif command -v popquiz >/dev/null 2>&1; then popquiz --hook\nfi\n`);
      chmodSync(hook, 0o755);
      console.log('popquiz will ask before each push. Skip one with POPQUIZ=off git push.');
    } else if (mine) { rmSync(hook); console.log('Removed.'); } else console.log('No popquiz hook here.');
    process.exit(0);
  }
  const quiz = makeQuiz(root, { base: o.base, n: +(o.n ?? 3) });
  if (o.json) { console.log(JSON.stringify(quiz, null, 2)); process.exit(0); }
  if (o.md) { process.stdout.write(markdown(quiz)); process.exit(0); }
  if (!quiz.questions.length) { if (!o.hook) console.log(`Nothing worth asking in ${quiz.base}.`); process.exit(0); }

  let input = process.stdin, output = process.stdout;
  if (o.hook) {
    // git feeds refs on stdin, so talk to the terminal directly. No terminal (CI, an agent, a GUI): let the push through.
    try { input = new tty.ReadStream(openSync('/dev/tty', 'r')); output = new tty.WriteStream(openSync('/dev/tty', 'w')); } catch { process.exit(0); }
  }
  const total = quiz.questions.length, need = Math.min(total, o.pass !== undefined ? +o.pass : Math.max(1, total - 1));
  const right = await play(quiz, { input, output, color: Boolean(output.isTTY && !process.env.NO_COLOR) });
  const passed = right !== null && right >= need;
  output.write(right === null ? `Stopped.${o.hook ? ' Not pushed.' : ''}\n` : `${right} of ${total}. ${passed ? 'You know this change.' : `You needed ${need}. Read the diff once more${o.hook ? '; not pushed' : ''}.`}\n`);
  process.exit(passed ? 0 : 1);
} catch (e) { if (o.hook) { console.error(`popquiz: ${e.message}`); process.exit(0); } die(e.message); }
