import { type Account, accountFor, type Memory } from './accounts.ts';
import { type Found, findAmounts, findDate } from './find.ts';
import { formatMoney } from './money.ts';

export type FieldName = 'amount' | 'direction' | 'date' | 'account' | 'method' | 'party' | 'tax';
export type Direction = 'out' | 'in';
export type Method = 'Bank' | 'Credit card' | 'Cash';

export interface Field<T = string> {
  value: T;
  /** The words it came from, or null when it was assumed, remembered or answered. */
  words: { start: number; end: number } | null;
  why: string;
}

export interface Question {
  field: 'amount' | 'direction' | 'account' | 'method';
  text: string;
  choices: string[];
}

export interface JournalLine {
  account: string;
  debit: bigint;
  credit: bigint;
}

/** Answers to earlier questions, by field, in the words of the choice that was picked. */
export type Answers = Partial<Record<Question['field'], string>>;

export interface Options {
  /** YYYY-MM-DD */
  today: string;
  answers?: Answers;
  memory?: Memory;
  /** Sales tax in basis points, used when the sentence mentions tax without a rate. Default: 1300. */
  taxRate?: number;
}

export interface Reading {
  fields: {
    amount?: Field<bigint>;
    direction?: Field<Direction>;
    date: Field;
    account?: Field<Account>;
    method?: Field<Method>;
    party?: Field;
    tax?: Field<bigint>;
  };
  /** What is still missing. There is no entry until it is answered. */
  question?: Question;
  entry?: JournalLine[];
}

const OUT = /\b(paid|pay|bought|buy|spent|spend|purchased|ordered|filled up|picked up|cost)\b/i;
const IN =
  /\b(received|got paid|sold|earned|deposited|collected|(?:client|customer)s? paid|paid me|paid us)\b/i;
const METHODS: [Method, RegExp][] = [
  ['Credit card', /\b(?:credit card|visa|mastercard|amex|(?:on|with|by) (?:my |the )?card)\b/i],
  ['Cash', /\b(?:in cash|with cash|by cash|cash)\b/i],
  [
    'Bank',
    /\b(?:debit(?: card)?|bank transfer|e-?transfer|wire|cheque|check|direct deposit|from the bank)\b/i,
  ],
];
const EXPENSES: Account[] = ['Office supplies', 'Meals', 'Travel', 'Professional fees', 'Repairs'];

/**
 * Reads one plain sentence into a journal entry. It is a set of rules and not a language model: the
 * same words always give the same entry, and every field can point at the words it came from. When
 * something is missing or could mean two things, it asks one question instead of guessing.
 */
export function read(
  text: string,
  { today, answers = {}, memory, taxRate = 1300 }: Options,
): Reading {
  const date = findDate(text, today);
  const fields: Reading['fields'] = {
    date: date
      ? at(date.value, date, `"${text.slice(date.start, date.end)}" is ${date.value}`)
      : { value: today, words: null, why: 'No date was given, so today' },
  };
  const ask = (field: Question['field'], question: string, choices: string[]): Reading => ({
    fields,
    question: { field, text: question, choices },
  });
  // Everything that is clear is filled in first, so that a question comes with the rest in place.
  let question: Reading | undefined;

  const amounts = findAmounts(text, date ? [date] : []);
  const distinct = [...new Set(amounts.map((a) => formatMoney(a.value)))];
  const picked = amounts.find((a) => formatMoney(a.value) === answers.amount);
  if (picked) fields.amount = at(picked.value, picked, 'You chose this amount');
  else if (distinct.length === 1)
    fields.amount = at(amounts[0]!.value, amounts[0]!, 'The only amount');
  else if (distinct.length === 0) question = ask('amount', 'How much was it?', []);
  else question = ask('amount', 'Which amount is the total?', distinct);

  const incoming = IN.exec(text);
  const outgoing = OUT.exec(text);
  if (answers.direction) {
    const value = answers.direction === 'Money in' ? 'in' : 'out';
    fields.direction = { value, words: null, why: 'You said so' };
  } else if (incoming) fields.direction = match('in', incoming, `"${incoming[0]}" means money in`);
  else if (outgoing) fields.direction = match('out', outgoing, `"${outgoing[0]}" means money out`);
  const direction = fields.direction?.value;

  const party = findParty(text, date);
  if (party) fields.party = at(party.value, party, 'The name in the sentence');

  // What was bought says more than the name of the shop: "lunch at Paper Street" is a meal.
  const rest = party
    ? text.slice(0, party.start) + ' '.repeat(party.end - party.start) + text.slice(party.end)
    : text;
  const suits = (h: { account: Account }) => (h.account === 'Sales') === (direction === 'in');
  const bought = accountFor(rest).filter(suits);
  const hints = bought.length > 0 ? bought : accountFor(text).filter(suits);
  const remembered = party && memory?.recall(party.value);
  if (answers.account) {
    fields.account = { value: answers.account as Account, words: null, why: 'You said so' };
  } else if (direction === 'in') {
    const hint = hints[0];
    fields.account = hint
      ? at('Sales', hint, `"${text.slice(hint.start, hint.end)}" points to Sales`)
      : { value: 'Sales', words: null, why: 'Money in is a sale unless you say otherwise' };
  } else if (remembered) {
    fields.account = { value: remembered, words: null, why: `You put ${party.value} here before` };
  } else if (hints.length === 1) {
    const hint = hints[0]!;
    const words = text.slice(hint.start, hint.end);
    fields.account = at(hint.account, hint, `"${words}" points to ${hint.account}`);
  }

  const methods = METHODS.flatMap(([value, pattern]) => {
    const m = pattern.exec(text);
    return m ? [match(value, m, `"${m[0]}"`)] : [];
  });
  if (answers.method) {
    fields.method = { value: answers.method as Method, words: null, why: 'You said so' };
  } else if (methods.length === 1) fields.method = methods[0]!;

  if (fields.amount) {
    const tax = findTax(text, fields.amount.value, taxRate);
    if (tax) {
      if (tax.added > 0n) {
        const why = `${formatMoney(fields.amount.value)} plus ${formatMoney(tax.added)} tax`;
        fields.amount = { ...fields.amount, value: fields.amount.value + tax.added, why };
      }
      fields.tax = tax.field;
    }
  }

  if (question) return question;
  if (!fields.direction)
    return ask('direction', 'Did the money go out or come in?', ['Money out', 'Money in']);
  if (!fields.account) {
    const what = party ? `What did you buy from ${party.value}?` : 'What was it for?';
    return ask('account', what, hints.length > 1 ? hints.map((h) => h.account) : EXPENSES);
  }
  if (!fields.method) {
    const text = direction === 'in' ? 'Where did the money go?' : 'How did you pay?';
    return ask(
      'method',
      text,
      direction === 'in' ? ['Bank', 'Cash'] : ['Credit card', 'Bank', 'Cash'],
    );
  }
  return { fields, entry: post(fields as Required<Reading['fields']>) };
}

function post(
  f: Reading['fields'] & { amount: Field<bigint>; account: Field; method: Field },
): JournalLine[] {
  const tax = f.tax?.value ?? 0n;
  const total = f.amount.value;
  const out = f.direction!.value === 'out';
  const line = (account: string, amount: bigint, debit: boolean): JournalLine => ({
    account,
    debit: debit ? amount : 0n,
    credit: debit ? 0n : amount,
  });
  const lines = [line(f.account.value, total - tax, out)];
  if (tax > 0n) lines.push(line(out ? 'Sales tax paid' : 'Sales tax collected', tax, out));
  lines.push(line(f.method.value, total, !out));
  return lines.sort((a, b) => Number(b.debit > 0n) - Number(a.debit > 0n));
}

/** "plus tax" adds tax to the amount. "including tax" takes it out of the amount. */
function findTax(text: string, amount: bigint, defaultRate: number) {
  const m =
    /\b(plus|and|before|including|incl\.?|with)\s+(?:(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|percent)\s+)?(?:the\s+)?(?:sales\s+)?(tax|hst|gst|vat)\b/i.exec(
      text,
    );
  if (!m) return null;
  const rate = m[2] ? Math.round(Number(m[2]) * 100) : defaultRate;
  const isAdded = /^(plus|and|before)$/i.test(m[1]!);
  const base = isAdded ? 10_000n : 10_000n + BigInt(rate);
  const tax = (amount * BigInt(rate) * 2n + base) / (2n * base);
  const why = `${rate / 100}% ${isAdded ? 'on top of' : 'inside'} ${formatMoney(amount)}`;
  return { added: isAdded ? tax : 0n, field: match(tax, m, why) };
}

/** A name is one or more capitalised words after "at", "from", "to", "for" or "by". */
function findParty(text: string, date: Found<unknown> | null): Found<string> | null {
  const pattern =
    /\b(?:at|from|to|for|by)\s+(?:the\s+)?((?:[A-Z][\w'&.-]*)(?:\s+(?:&\s+)?[A-Z][\w'&.-]*)*)/g;
  for (const m of text.matchAll(pattern)) {
    const value = m[1]!.replace(/[.,]+$/, '');
    const start = m.index + m[0].length - m[1]!.length;
    const end = start + value.length;
    if (date && start < date.end && end > date.start) continue;
    if (/^(I|Visa|Mastercard|Amex|HST|GST|VAT)$/i.test(value)) continue;
    return { value, start, end };
  }
  // "Northwind paid me 500": the one who paid stands in front.
  const payer = /\b([A-Z][\w'&-]*(?:\s+[A-Z][\w'&-]*)*)\s+paid\s+(?:me|us)\b/.exec(text);
  if (!payer) return null;
  return { value: payer[1]!, start: payer.index, end: payer.index + payer[1]!.length };
}

function at<T>(value: T, { start, end }: { start: number; end: number }, why: string): Field<T> {
  return { value, words: { start, end }, why };
}

function match<T>(value: T, m: RegExpExecArray, why: string): Field<T> {
  return at(value, { start: m.index, end: m.index + m[0].length }, why);
}
