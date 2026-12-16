# ProofLedger

Tamper-proof bookkeeping on Solana. Every journal entry is sealed on the Solana
blockchain (devnet) the moment it is posted. An auditor can later check the ledger file
against the blockchain and see, entry by entry, whether anything was changed, deleted,
added later or backdated.

**Live app:** https://proofledger-vse.vercel.app

Final project for the Bitcoin and Blockchain Practical Course, VŠE Prague (December 2026).
Team: Otto-Villem Valmas and Sten Tristan Laur.

## How it works

1. **Post.** The bookkeeper posts a journal entry (date, description, debit, credit,
   amount). The browser makes its SHA-256 fingerprint. The fingerprint also includes the
   previous entry's fingerprint and the ledger's secret key, so the entries form a chain
   and nobody can guess an entry from its fingerprint.
2. **Seal.** The company wallet signs one Solana transaction with one memo:
   `ProofLedger v1 <ledgerId> #<n> <fingerprint>`. It is confirmed in about a second and
   gets a time nobody can change. Only fingerprints go on the blockchain, never amounts,
   names or descriptions.
3. **Correct.** Posted entries can never be edited. Mistakes are fixed with "Reverse"
   (storno): a new entry with debit and credit swapped, sealed too.
4. **Audit.** The auditor drops the ledger file (.json) and enters the company's wallet
   address. ProofLedger reads all seals of that address from Solana and checks every entry.

Audit results:

| Result | Meaning |
|---|---|
| UNCHANGED | Exactly as it was posted |
| POSTED LATE | Unchanged, but posted more than 31 days after its date (possible backdating) |
| FUTURE DATE | Unchanged, but dated after the day it was posted |
| SEALED TWICE | Matches the original, but the same number was sealed again later |
| CHANGED | Edited after posting |
| REPLACED | Matches a later seal, not the original one |
| DELETED | Sealed on Solana, but missing from the file |
| NOT ON BLOCKCHAIN | In the file, but never sealed (added later) |

## Known limits

- It proves that entries were not changed after posting, not that they were correct.
- It cannot see transactions that were never posted (the auditor still compares with
  bank statements).
- The company must tell the auditor its official wallet address.
- Devnet only (Solana's free test network). On mainnet one entry would cost a fraction
  of a cent.
- The demo faucet's key is public in the code (see below). That is fine on devnet, where
  test SOL has no value, but must never be done with real money.

## Tested on real Solana devnet (December 2026)

- Entries are sealed in about 1 second (measured 0.9 – 1.3 s); the trial balance stays
  balanced, also after a reversal.
- A clean ledger file gives ALL ENTRIES VERIFIED.
- A tampered file (amount 1,200 → 12,000, one entry deleted, a fake entry added) gives
  CHANGED / DELETED / NOT ON BLOCKCHAIN on exactly those rows; the rest stay green.
- A brand-new browser gets test SOL from the demo faucet and can post right away.
- Phone layout, light and dark mode.

## Use it

1. Ledger tab: connect a Solana wallet (Phantom, devnet), or click "Use the built-in test
   wallet". A new test wallet automatically gets 0.02 test SOL from the demo faucet;
   otherwise use "Get test SOL" or https://faucet.solana.com.
2. Create the ledger and post journal entries. Each one shows its steps
   (Fingerprint → Signed → Sent → Confirmed) and how fast Solana sealed it.
3. Download the ledger file (.json). It is the only full copy and holds the ledger's
   secret key, so give it only to your auditor.
4. Audit tab: drop the ledger file, enter the company wallet address, click
   "Check on Solana".

**Demo faucet:** faucet.solana.com now asks for a GitHub login, so the app has its own
devnet sponsor wallet (`6mctkMhK1owztEwDSzEX9fAKtvXS9grVjevoAxVZvXZh`, src/sponsor.js).
It gives every new wallet 0.02 SOL once. If it runs dry, the app falls back to devnet's
own airdrop; refill the sponsor at https://faucet.solana.com.

## Run it

    npm install
    npm run dev      → open http://localhost:5173

Build for hosting (e.g. Vercel): `npm run build` → the `dist` folder.

## Files

| File | What it does |
|---|---|
| index.html | Page layout: Ledger, Audit, How it works |
| src/ledger.js | Accounting logic: fingerprints (SHA-256 hash chain), memo format, audit comparison, trial balance, JSON/CSV export |
| src/solana.js | Wallet connection, finding the memo program on devnet, sending and confirming transactions, reading seals |
| src/sponsor.js | Demo faucet: a devnet sponsor wallet gives new wallets 0.02 test SOL |
| src/test-wallet.js | Built-in devnet test wallet (no browser extension needed) |
| src/app.js | Ledger page (bookkeeper side), posting steps, download reminder |
| src/audit.js | Audit page (auditor side) |
| src/seals.js | Seal graphics for the ledger margin and audit results |
| src/style.css, src/ledger.css, src/verify.css | Styles, light and dark mode |
| src/theme.js | Dark mode switch (dark by default) |
| src/dots.js | Dotted background that moves gently away from the mouse |
| src/network.js | Live Solana devnet badge in the header (current slot) |
| src/glow.js | Soft blue glow on cards that follows the mouse |
| src/intro.js | Opening animation: the seal is drawn, then flies to the logo (once per session) |

## Background

The project started as ProofStamp: file timestamps in Bitcoin via OpenTimestamps (kept in
the git tag `proofstamp-bitcoin`). After teacher feedback (Bitcoin is too slow, use
Solana, make it less general) it became this accounting audit trail on Solana.
