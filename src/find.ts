/** A value found in the sentence and where: text.slice(start, end) are the words behind it. */
export interface Found<T> {
  value: T;
  start: number;
  end: number;
}

const UNITS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const NUMBER_WORD = `(?:${[...UNITS, ...TENS].join('|')})`;
const SCALE = '(?:hundred|thousand)';
const WORDS = `${NUMBER_WORD}(?:[\\s-]+(?:and\\s+(?=${NUMBER_WORD}))?(?:${NUMBER_WORD}|${SCALE}))*`;
const DIGITS = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?';

/** "one thousand two hundred and fifty" is 1250. Returns null for words that make no number. */
export function wordsToNumber(words: string): number | null {
  let total = 0;
  let group = 0;
  let last = Number.POSITIVE_INFINITY;
  for (const w of words.toLowerCase().split(/[\s-]+/)) {
    if (w === 'and') continue;
    const unit = UNITS.indexOf(w);
    const ten = TENS.indexOf(w);
    if (w === 'hundred' && group > 0 && group < 100) {
      group *= 100;
      last = 100;
    } else if (w === 'thousand' && group > 0 && total === 0) {
      total = group * 1000;
      group = 0;
      last = Number.POSITIVE_INFINITY;
    } else if (unit >= 0 && last > (unit > 9 ? 99 : 19)) {
      group += unit;
      last = 1;
    } else if (ten >= 0 && last > 99) {
      group += (ten + 2) * 10;
      last = 20;
    } else return null;
  }
  return total + group;
}

const toCents = (text: string): bigint => {
  const [whole, part = ''] = text.replaceAll(',', '').split('.');
  return BigInt(whole!) * 100n + BigInt(part.padEnd(2, '0'));
};

/**
 * Finds amounts of money. Numbers that say they are money ("$45", "45 dollars", "12.50") win over
 * bare ones. Spans in `taken`, such as a date, are not looked at.
 */
export function findAmounts(text: string, taken: readonly Found<unknown>[] = []): Found<bigint>[] {
  const pattern = new RegExp(
    `(?<sign>\\$\\s?)?(?<![\\d.,])\\b(?:(?<digits>${DIGITS})(?<k>k\\b)?|(?<words>${WORDS}))(?![\\d%])(?<unit>\\s*(?:dollars?|bucks|cad|usd)\\b)?(?:\\s+(?:and\\s+)?(?<cents>\\d{1,2}|${WORDS})\\s+cents\\b)?`,
    'gi',
  );
  const strong: Found<bigint>[] = [];
  const bare: Found<bigint>[] = [];
  for (const m of text.matchAll(pattern)) {
    const g = m.groups!;
    const start = m.index;
    const end = start + m[0].length;
    if (taken.some((t) => start < t.end && end > t.start)) continue;
    if (/^\s*(?:%|percent)/i.test(text.slice(end))) continue;
    const whole = g.words ? wordsToNumber(g.words) : null;
    if (g.words && whole === null) continue;
    let value = g.digits ? toCents(g.digits) * (g.k ? 1000n : 1n) : BigInt(whole!) * 100n;
    if (g.cents && (g.unit || g.sign)) {
      const cents = /^\d/.test(g.cents) ? Number(g.cents) : wordsToNumber(g.cents);
      if (cents === null || cents > 99) continue;
      value += BigInt(cents);
    }
    if (value === 0n) continue;
    (g.sign || g.unit || g.k || g.digits?.includes('.') ? strong : bare).push({
      value,
      start,
      end,
    });
  }
  return strong.length > 0 ? strong : bare;
}

const DAY = 86_400_000;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS =
  'january february march april may june july august september october november december'.split(
    ' ',
  );

/** Finds the date a sentence is about. Dates without a year are the latest one not after today. */
export function findDate(text: string, today: string): Found<string> | null {
  const now = Date.parse(`${today}T00:00:00Z`);
  const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
  const found = (m: RegExpExecArray, time: number) => ({
    value: iso(time),
    start: m.index,
    end: m.index + m[0].length,
  });

  let m = /\b\d{4}-\d{2}-\d{2}\b/.exec(text);
  if (m) {
    const time = Date.parse(`${m[0]}T00:00:00Z`);
    if (!Number.isNaN(time) && iso(time) === m[0]) return found(m, time);
  }
  m = /\bthe day before yesterday\b/i.exec(text);
  if (m) return found(m, now - 2 * DAY);
  m = /\b(today|this morning|tonight|yesterday|last night)\b/i.exec(text);
  if (m) return found(m, now - (/yesterday|last night/i.test(m[0]) ? DAY : 0));
  m = new RegExp(`\\b(\\d{1,3}|an?|${WORDS})\\s+(day|week)s?\\s+ago\\b`, 'i').exec(text);
  if (m) {
    const n = /^an?$/i.test(m[1]!) ? 1 : (wordsToNumber(m[1]!) ?? Number(m[1]));
    if (!Number.isNaN(n)) return found(m, now - n * DAY * (/week/i.test(m[2]!) ? 7 : 1));
  }
  m = new RegExp(`\\b(?:last|on|this past)\\s+(${DAYS.join('|')})\\b`, 'i').exec(text);
  if (m) {
    const back = (new Date(now).getUTCDay() - DAYS.indexOf(m[1]!.toLowerCase()) + 7) % 7;
    return found(m, now - (back || 7) * DAY);
  }
  const month = `(${MONTHS.map((x) => `${x}|${x.slice(0, 3)}`).join('|')})\\.?`;
  const after = new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![,.]?\\d)`, 'i').exec(
    text,
  );
  const before = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}(?![a-z])`,
    'i',
  ).exec(text);
  m = after ?? before;
  if (m) {
    const name = (after ? m[1]! : m[2]!).toLowerCase().slice(0, 3);
    const day = Number(after ? m[2] : m[1]);
    const index = MONTHS.findIndex((x) => x.startsWith(name));
    const year = new Date(now).getUTCFullYear();
    for (const y of [year, year - 1]) {
      const time = Date.UTC(y, index, day);
      if (new Date(time).getUTCMonth() !== index || day === 0) continue;
      if (time <= now) return found(m, time);
    }
  }
  return null;
}
