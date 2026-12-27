import { createInterface } from 'node:readline';

/** Asks on the given streams. Resolves with the number of right answers, or null if the person quits. */
export async function play(quiz, { input, output, color = false }) {
  const c = (n, s) => (color ? `\x1b[${n}m${s}\x1b[0m` : s), say = (s = '') => output.write(s + '\n');
  const rl = createInterface({ input, output, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  let right = 0;
  say(`\n${c(1, `${quiz.questions.length} question${quiz.questions.length > 1 ? 's' : ''} about ${quiz.base}`)}   (q to quit)\n`);
  try {
    for (const [i, q] of quiz.questions.entries()) {
      say(c(1, `${i + 1}. ${q.ask}`));
      if (q.code) { say(c(2, `   ${q.file}`)); q.code.forEach((l) => say(`   ${c(2, String(l.line).padStart(4))}  ${l.text}`)); }
      q.options.forEach((o, k) => say(`   ${'ABCD'[k]}) ${o}`));
      let pick;
      while (pick === undefined) {
        output.write('   > ');
        const { value, done } = await lines.next();
        const v = (value ?? '').trim().toLowerCase();
        if (done || v === 'q') { say(); return null; }
        const k = v.length === 1 && 'abcd'.includes(v) ? 'abcd'.indexOf(v) : q.options.findIndex((o) => o.toLowerCase() === v);
        if (q.options[k] !== undefined) pick = q.options[k];
        else say(`   Type a letter from A to ${'ABCD'[q.options.length - 1]}.`);
      }
      if (pick === q.answer) { right++; say(`   ${c(32, 'Right.')} ${q.why}\n`); } else say(`   ${c(31, `No, it's ${q.answer}.`)} ${q.why}\n`);
    }
    return right;
  } finally { rl.close(); }
}
