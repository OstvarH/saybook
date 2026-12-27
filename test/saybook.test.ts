import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wordsToNumber } from '../src/find.ts';
import { type Answers, findAmounts, findDate, Memory, type Reading, read } from '../src/index.ts';

const today = '2026-04-15'; // A Wednesday.
const say = (text: string, answers: Answers = {}, memory?: Memory) =>
  read(text, { today, answers, ...(memory && { memory }) });
const book = (r: Reading) => {
  assert.ok(r.entry, `asked: ${r.question?.text}`);
  const total = (side: 'debit' | 'credit') => r.entry!.reduce((s, l) => s + l[side], 0n);
  assert.equal(total('debit'), total('credit'));
  return r.entry.map((l) => [l.account, l.debit > 0n ? 'Dr' : 'Cr', l.debit + l.credit]);
};

test('reads a whole purchase from one sentence', () => {
  const r = say('Yesterday I paid 45 dollars for gas at Corner Fuel with my card');
  assert.deepEqual(book(r), [
    ['Fuel', 'Dr', 4500n],
    ['Credit card', 'Cr', 4500n],
  ]);
  assert.equal(r.fields.date.value, '2026-04-14');
  assert.equal(r.fields.party?.value, 'Corner Fuel');
});

test('reads money coming in', () => {
  const r = say('Northwind paid me $1,200.50 by e-transfer on April 3');
  assert.deepEqual(book(r), [
    ['Bank', 'Dr', 120050n],
    ['Sales', 'Cr', 120050n],
  ]);
  assert.equal(r.fields.party?.value, 'Northwind');
  assert.equal(r.fields.date.value, '2026-04-03');
});

test('puts tax on top or takes it out, to the cent', () => {
  assert.deepEqual(book(say('Bought paper for $100 plus HST in cash')), [
    ['Office supplies', 'Dr', 10000n],
    ['Sales tax paid', 'Dr', 1300n],
    ['Cash', 'Cr', 11300n],
  ]);
  assert.deepEqual(book(say('Bought paper for $100 including 5% tax in cash')), [
    ['Office supplies', 'Dr', 9524n],
    ['Sales tax paid', 'Dr', 476n],
    ['Cash', 'Cr', 10000n],
  ]);
});

test('every field points at the words it came from', () => {
  const text = 'Spent $18.40 on lunch at Harbour Cafe last Friday, cash';
  const { fields } = say(text);
  const words = (f?: { words: { start: number; end: number } | null }) =>
    f?.words ? text.slice(f.words.start, f.words.end) : null;
  assert.equal(words(fields.amount), '$18.40');
  assert.equal(words(fields.account), 'lunch');
  assert.equal(words(fields.party), 'Harbour Cafe');
  assert.equal(words(fields.date), 'last Friday');
  assert.equal(words(fields.method), 'cash');
  assert.equal(fields.date.value, '2026-04-10');
});

test('asks one thing at a time and never books a guess', () => {
  const text = 'Paid 80 to Maple Services';
  const first = say(text);
  assert.equal(first.entry, undefined);
  assert.equal(first.question?.field, 'account');
  const second = say(text, { account: 'Repairs' });
  assert.equal(second.question?.field, 'method');
  assert.deepEqual(book(say(text, { account: 'Repairs', method: 'Bank' })), [
    ['Repairs', 'Dr', 8000n],
    ['Bank', 'Cr', 8000n],
  ]);
});

test('asks which amount is meant, and what "gas" means next to a second hint', () => {
  const two = say('Paid $20 and $35 for lunch in cash');
  assert.deepEqual(two.question?.choices, ['20.00', '35.00']);
  assert.equal(
    say('Paid $20 and $35 for lunch in cash', { amount: '35.00' }).fields.amount?.value,
    3500n,
  );
  assert.deepEqual(say('Paid $60 for gas and lunch in cash').question?.choices.sort(), [
    'Fuel',
    'Meals',
  ]);
  assert.equal(say('Paid the gas bill, $60, in cash').fields.account?.value, 'Utilities');
  assert.equal(say('Lunch with a client').question?.field, 'amount');
  assert.equal(say('$20 lunch in cash').question?.field, 'direction');
});

test('the name of a shop does not outweigh what was bought there', () => {
  const text = 'Paid $12 for lunch at Paper Street in cash';
  const { account } = say(text).fields;
  assert.equal(account?.value, 'Meals');
  assert.equal(text.slice(account!.words!.start, account!.words!.end), 'lunch');
  assert.equal(say('Paid $60 at Corner Fuel in cash').fields.account?.value, 'Fuel');
});

test('remembers an answer for the next time', () => {
  const memory = new Memory();
  assert.equal(say('Paid $80 to Maple Services in cash', {}, memory).question?.field, 'account');
  memory.learn('Maple Services', 'Repairs');
  const again = say('Paid $95 to Maple Services in cash', {}, new Memory(memory.entries()));
  assert.equal(again.fields.account?.value, 'Repairs');
  assert.ok(again.entry);
});

test('numbers in words', () => {
  const cases: [string, number | null][] = [
    ['forty-five', 45],
    ['one hundred and five', 105],
    ['one thousand two hundred and fifty', 1250],
    ['twelve hundred', 1200],
    ['ninety nine thousand nine hundred ninety nine', 99_999],
    ['five six', null],
    ['twenty eleven', null],
    ['twenty thirty', null],
  ];
  for (const [words, n] of cases) assert.equal(wordsToNumber(words), n, words);
  const cents = (s: string) => findAmounts(s).map((a) => a.value);
  assert.deepEqual(cents('forty five dollars and twenty cents'), [4520n]);
  assert.deepEqual(cents('1.2k'), [120_000n]);
  assert.deepEqual(cents('$1,234.5'), [123_450n]);
  assert.deepEqual(cents('12 boxes for $30'), [3000n]);
  assert.deepEqual(cents('about 13% off'), []);
});

test('dates', () => {
  const cases: [string, string | undefined][] = [
    ['today', '2026-04-15'],
    ['the day before yesterday', '2026-04-13'],
    ['three days ago', '2026-04-12'],
    ['a week ago', '2026-04-08'],
    ['last wednesday', '2026-04-08'],
    ['on Monday', '2026-04-13'],
    ['Mar 3rd', '2026-03-03'],
    ['3 March', '2026-03-03'],
    ['December 31', '2025-12-31'],
    ['2026-02-28', '2026-02-28'],
    ['2026-02-30', undefined],
    ['February 30', undefined],
    ['nothing here', undefined],
  ];
  for (const [text, date] of cases) assert.equal(findDate(text, today)?.value, date, text);
  assert.equal(say('Paid 45 for lunch on March 3 in cash').fields.amount?.value, 4500n);
});

test('every mix of these phrases gives the entry it should', () => {
  const amounts: [string, bigint][] = [
    ['$45', 4500n],
    ['45.10', 4510n],
    ['two hundred dollars', 20000n],
  ];
  const things: [string, string][] = [
    ['gas', 'Fuel'],
    ['a taxi', 'Travel'],
    ['internet', 'Phone and internet'],
  ];
  const methods: [string, string][] = [
    ['in cash', 'Cash'],
    ['with my card', 'Credit card'],
    ['by cheque', 'Bank'],
  ];
  const dates: [string, string][] = [
    ['', today],
    ['yesterday', '2026-04-14'],
    ['on March 3', '2026-03-03'],
  ];
  const places = ['', 'at Maple Corner', 'from B&B Supply'];
  let count = 0;
  for (const verb of ['Paid', 'I spent', 'We paid']) {
    for (const [a, cents] of amounts) {
      for (const [thing, account] of things) {
        for (const [how, method] of methods) {
          for (const [when, date] of dates) {
            for (const place of places) {
              const text = `${verb} ${a} for ${thing} ${place} ${how} ${when}`
                .replace(/\s+/g, ' ')
                .trim();
              const r = say(text);
              assert.deepEqual(
                book(r),
                [
                  [account, 'Dr', cents],
                  [method, 'Cr', cents],
                ],
                text,
              );
              assert.equal(r.fields.date.value, date, text);
              assert.equal(r.fields.party?.value ?? '', place.replace(/^(at|from) /, ''), text);
              count++;
            }
          }
        }
      }
    }
  }
  assert.equal(count, 729);
});
