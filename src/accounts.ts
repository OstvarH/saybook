export type Account =
  | 'Fuel'
  | 'Meals'
  | 'Office supplies'
  | 'Software'
  | 'Advertising'
  | 'Rent'
  | 'Utilities'
  | 'Phone and internet'
  | 'Travel'
  | 'Professional fees'
  | 'Insurance'
  | 'Repairs'
  | 'Bank fees'
  | 'Sales';

/** Words that point to an account. Longer phrases are tried first. */
const HINTS: Record<Account, string> = {
  Fuel: 'gas|gasoline|petrol|fuel|diesel',
  Meals: 'lunch|dinner|breakfast|coffee|restaurant|meal|meals|catering',
  'Office supplies': 'paper|ink|toner|stationery|pens|office supplies|envelopes|printer',
  Software: 'software|subscription|hosting|domain|app|licence|license',
  Advertising: 'ad|ads|advertising|flyers|marketing|sign|signs|billboard|business cards',
  Rent: 'rent|office rent|desk rent',
  Utilities: 'electricity|hydro|water bill|heating|utilities|gas bill',
  'Phone and internet': 'phone bill|phone|internet|mobile plan|wifi',
  Travel: 'taxi|cab|flight|hotel|train|parking|toll|bus|uber',
  'Professional fees': 'lawyer|accountant|legal|consultant|bookkeeper|notary',
  Insurance: 'insurance|premium',
  Repairs: 'repair|repairs|plumber|electrician|fixed|maintenance',
  'Bank fees': 'bank fee|bank fees|service charge|overdraft|wire fee',
  Sales: 'invoice|sale|sales|client paid|customer paid|sold',
};

const LIST = Object.entries(HINTS)
  .flatMap(([account, words]) => words.split('|').map((w) => [w, account as Account] as const))
  .sort((a, b) => b[0].length - a[0].length);

/** Every account a sentence hints at, best first. "gas bill" hides the shorter hint "gas". */
export function accountFor(text: string): { account: Account; start: number; end: number }[] {
  const found: { account: Account; start: number; end: number }[] = [];
  for (const [word, account] of LIST) {
    const m = new RegExp(`\\b${word}\\b`, 'i').exec(text);
    if (!m) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (found.some((f) => start < f.end && end > f.start)) continue;
    if (!found.some((f) => f.account === account)) found.push({ account, start, end });
  }
  return found;
}

/** Remembers which account each supplier or customer went to, so the same question is asked once. */
export class Memory {
  private readonly known = new Map<string, [party: string, account: Account]>();

  constructor(saved: Iterable<readonly [string, Account]> = []) {
    for (const [party, account] of saved) this.learn(party, account);
  }

  learn(party: string, account: Account): void {
    this.known.set(party.trim().toLowerCase(), [party.trim(), account]);
  }

  recall(party: string): Account | undefined {
    return this.known.get(party.trim().toLowerCase())?.[1];
  }

  entries(): [string, Account][] {
    return [...this.known.values()];
  }
}
