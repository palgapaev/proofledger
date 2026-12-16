# ProofLedger

Tamper-proof bookkeeping on Solana. Every journal entry is sealed on the Solana
blockchain (devnet) the moment it is posted. An auditor can later check the ledger file
against the blockchain and see, entry by entry, whether anything was changed, deleted,
added later or backdated.

**Live app:** https://proofledger-vse.vercel.app

Final project for the Bitcoin and Blockchain Practical Course, VŠE Prague (December 2026).
Team: Otto-Villem Valmas and Sten Tristan Laur.

## Run it

    npm install
    npm run dev      → open http://localhost:5173

Build for hosting (e.g. Vercel): `npm run build` → the `dist` folder.

## Use it

1. Ledger tab: connect a Solana wallet (Phantom), or click "Use the built-in test
   wallet". A new test wallet automatically gets 0.02 test SOL from the built-in demo
   faucet (src/sponsor.js); otherwise use "Get test SOL" or https://faucet.solana.com.
2. Create the ledger, post journal entries (date, description, debit, credit, amount).
   Each entry is sealed on Solana in about a second. Mistakes are fixed with "Reverse".
3. Download the ledger file (.json).
4. Audit tab: drop the ledger file, enter the company wallet address, click
   "Check on Solana".

## Files

| File | What it does |
|---|---|
| index.html | Page layout: Ledger, Audit, How it works |
| src/ledger.js | Accounting logic: fingerprints (SHA-256 hash chain), memo format, audit comparison, trial balance, JSON/CSV export |
| src/solana.js | Wallet connection, finding the memo program on devnet, sending and confirming transactions, reading seals |
| src/sponsor.js | Demo faucet: a devnet sponsor wallet gives new wallets 0.02 test SOL |
| src/test-wallet.js | Built-in devnet test wallet (no browser extension needed) |
| src/app.js | Ledger page (bookkeeper side) |
| src/audit.js | Audit page (auditor side) |
| src/seals.js | Seal graphics for the ledger margin and audit results |
| src/style.css, src/ledger.css, src/verify.css | Styles, light and dark mode |
| src/theme.js | Dark mode switch |
| src/dots.js | Dotted background that moves gently away from the mouse |
| src/network.js | Live Solana devnet badge in the header (current slot) |
| src/glow.js | Soft blue glow on cards that follows the mouse |
| src/intro.js | Opening animation: the seal is drawn, then flies to the logo (once per session) |
| PROJECT_NOTES.md | Decisions, testing, known limits, demo script |

Only fingerprints go on the blockchain, never amounts, names or descriptions.
