# saybook

[![CI](https://github.com/OstvarH/saybook/actions/workflows/ci.yml/badge.svg)](https://github.com/OstvarH/saybook/actions/workflows/ci.yml)

Turns a plain sentence into a balanced journal entry, in TypeScript.

**[Open the live demo](https://ostvarh.github.io/saybook/)** and write what you paid for today.

[![A sentence with each part marked, next to its journal entry](docs/demo.png)](https://ostvarh.github.io/saybook/)

## What it does

- **Reads** amounts ("$1,234.50", "forty five dollars and twenty cents", "1.2k"), dates ("last Friday",
  "three days ago"), names, payment methods, and tax on top or included.
- **Shows its evidence.** Every field points at the words it came from, or says that it was assumed,
  remembered or answered.
- **Asks instead of guessing.** Two amounts, an unknown supplier or a missing payment method lead to
  one question. There is no entry until it is answered.
- **Remembers.** Tell it once that Maple Services is a repair, and it does not ask again.

## Use it

```ts
import { Memory, read } from './src/index.ts';

const memory = new Memory();
const options = { today: '2026-04-15', memory };

read('Yesterday I paid 45 dollars for gas at Corner Fuel with my card', options).entry;
// Fuel         45.00
// Credit card         45.00

const text = 'Paid $80 to Maple Services in cash';
read(text, options).question; // { field: 'account', text: 'What did you buy from Maple Services?', ... }
memory.learn('Maple Services', 'Repairs');
read(text, options).entry; // Repairs 80.00, Cash 80.00
```

## Rules, not a language model

The same sentence always gives the same entry, offline and in an instant. The price is range: it knows
English, a short list of accounts and one transaction per sentence. It also works as a check behind a
language model, because it can say which words support a figure.

## How it is tested

Besides the hand-written cases, 729 combinations of verbs, amounts, purchases, places, dates and
payment methods must each give exactly the right entry.

## Develop

```sh
pnpm install
pnpm check   # lint, types, tests, build and demo site
```

Node 22.18 or later. No runtime dependencies. MIT licence.
