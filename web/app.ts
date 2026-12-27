import { type Account, Memory } from '../src/accounts.ts';
import { formatMoney } from '../src/money.ts';
import { type Answers, type Field, type FieldName, type Reading, read } from '../src/read.ts';

const el = (id: string) => document.getElementById(id)!;
const input = el('text') as HTMLInputElement;
const EXAMPLES = [
  'Yesterday I paid forty five dollars for gas at Corner Fuel with my card',
  'Northwind paid me $1,200 plus HST by e-transfer',
  'Paid $80 to Maple Services in cash',
  'Paid $20 and $35 for lunch on March 3',
];
const LABELS: Record<FieldName, string> = {
  amount: 'Amount',
  direction: 'Direction',
  date: 'Date',
  account: 'Account',
  method: 'Paid with',
  party: 'Who',
  tax: 'Sales tax',
};
const memory = new Memory();
let answers: Answers = {};

const now = new Date();
const two = (n: number) => String(n).padStart(2, '0');
const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;

function node(tag: string, text = '', className = ''): HTMLElement {
  const e = document.createElement(tag);
  e.textContent = text;
  if (className) e.className = className;
  return e;
}

const named = (r: Reading) =>
  (Object.entries(r.fields) as [FieldName, Field<unknown> | undefined][]).filter(
    (x): x is [FieldName, Field<unknown>] => x[1] !== undefined,
  );

function present(name: FieldName, value: unknown): string {
  if (typeof value === 'bigint') return formatMoney(value);
  if (name === 'direction') return value === 'in' ? 'Money in' : 'Money out';
  return String(value);
}

function mark(text: string, r: Reading): void {
  const spans = named(r)
    .flatMap(([name, f]) => (f.words ? [{ name, ...f.words }] : []))
    .sort((a, b) => a.start - b.start);
  const parts: (string | HTMLElement)[] = [];
  let from = 0;
  for (const s of spans) {
    if (s.start < from) continue; // Two fields can share a word. The first one keeps it.
    parts.push(text.slice(from, s.start));
    const m = node('mark', text.slice(s.start, s.end));
    m.style.setProperty('--c', `var(--${s.name})`);
    m.title = LABELS[s.name];
    parts.push(m);
    from = s.end;
  }
  el('marked').replaceChildren(...parts, text.slice(from));
}

function draw(): void {
  const text = input.value;
  const r = read(text, { today, answers, memory });
  mark(text, r);

  const [line, choices] = el('ask').children as unknown as [HTMLElement, HTMLElement];
  el('ask').hidden = !r.question || !text.trim();
  if (r.question) {
    const { field, text: question, choices: options } = r.question;
    line.textContent = options.length ? question : `${question} Add it to the sentence.`;
    choices.replaceChildren(
      ...options.map((choice) => {
        const b = node('button', choice) as HTMLButtonElement;
        b.type = 'button';
        b.onclick = () => {
          answers = { ...answers, [field]: choice };
          const party = r.fields.party?.value;
          if (field === 'account' && party) memory.learn(party, choice as Account);
          draw();
        };
        return b;
      }),
    );
  }

  el('fields').replaceChildren(
    ...named(r).map(([name, f]) => {
      const row = node('div');
      const dd = node('dd');
      const value = node(f.words ? 'mark' : 'span', present(name, f.value));
      value.style.setProperty('--c', `var(--${name})`);
      dd.append(value, node('small', f.why));
      row.append(node('dt', LABELS[name]), dd);
      return row;
    }),
  );

  if (r.entry) {
    const table = node('table');
    const cell = (c: bigint) => (c ? formatMoney(c) : '');
    const total = formatMoney(r.entry.reduce((s, l) => s + l.debit, 0n));
    table.innerHTML = `<thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead><tbody>${r.entry
      .map(
        (l) => `<tr><td>${l.account}</td><td>${cell(l.debit)}</td><td>${cell(l.credit)}</td></tr>`,
      )
      .join('')}</tbody><tfoot><tr><td>Total</td><td>${total}</td><td>${total}</td></tr></tfoot>`;
    el('entry').replaceChildren(table);
  } else {
    const wait = text.trim()
      ? 'Nothing is booked until the question is answered.'
      : 'Write a sentence first.';
    el('entry').replaceChildren(node('p', wait, 'muted'));
  }
  const known = memory.entries().map(([party, account]) => `${party} goes to ${account}`);
  el('memory').textContent = known.length ? `Remembered: ${known.join(', ')}.` : '';
}

function use(text: string): void {
  input.value = text;
  answers = {};
  draw();
}
for (const text of EXAMPLES) {
  const b = node('button', text) as HTMLButtonElement;
  b.type = 'button';
  b.onclick = () => use(text);
  el('try').append(b);
}
input.oninput = () => {
  answers = {}; // Answers belong to the sentence they were given for.
  draw();
};
use(EXAMPLES[0]!);
