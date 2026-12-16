# ProofLedger – Project Notes

## The idea
ProofLedger is tamper-proof bookkeeping on Solana. Every journal entry is sealed on the
Solana blockchain the moment it is posted. An auditor can later check the ledger file
against the blockchain and see, row by row, whether anything was changed, deleted, added
later or backdated.

Course: Bitcoin and Blockchain Practical Course (VŠE Prague, Erasmus).
Team: Otto-Villem Valmas (building), Sten Tristan Laur (planning, testing, presentation).
Presentation: 15 December 2026. Budget: €0.
Live app: https://proofledger-vse.vercel.app (Vercel, deployed from `main`).

History: started as ProofStamp (file timestamps in Bitcoin via OpenTimestamps, kept in the git tag
`proofstamp-bitcoin`). Teacher feedback on 25 Nov: Bitcoin is too slow, use Solana, make it
less general. On 2 Dec the brief became "Solana + business/accounting", so we chose this
audit-trail ledger. Built on the `solana-ledger` branch, merged into `main` on 16 Dec.

## How it works
1. Bookkeeper connects the company wallet (Phantom, devnet) and creates a ledger
   (company name → random ledger ID + secret key).
2. Each entry: date, description, debit account, credit account, amount (EUR).
   Fingerprint = SHA-256( secret | previous entry's fingerprint | entry in fixed form ).
   Entry #1 uses a "genesis" fingerprint made from the ledger ID + secret.
3. Posting = one Solana transaction with one memo:
   `ProofLedger v1 <ledgerId> #<n> <fingerprint>` (about 95 characters).
4. Posted entries can never be edited. Mistakes are fixed with "Reverse" (storno): a new
   entry with debit and credit swapped, also sealed.
5. Ledger file (.json) = the whole ledger incl. secret key. Also a CSV for Excel.
6. Audit page: ledger file + company wallet address → reads all memos of that address
   (getSignaturesForAddress) → compares each entry. For row n it uses the ORIGINAL seal
   of row n-1 from the blockchain as "previous", so one changed row does not turn every
   later row red.

Audit results:
- UNCHANGED (green)
- POSTED LATE (amber) – posted more than 31 days after its date (possible backdating)
- FUTURE DATE (amber) – dated after the day it was posted
- SEALED TWICE (amber) – matches the original, but the number was sealed again later
- CHANGED (red) – edited after posting
- REPLACED (red) – matches a later seal, not the original one
- DELETED (red) – sealed on Solana, missing from the file
- NOT ON BLOCKCHAIN (red) – in the file, never sealed

## Decisions made
- Client-only static website, no backend, no database, no smart contract.
- Vite + vanilla JavaScript.
- Solana devnet (free). RPC: https://api.devnet.solana.com
- Wallet: wallet-standard (`@wallet-standard/app`), prefers Phantom, then MetaMask. The
  wallet only SIGNS; the app sends the transaction to devnet itself.
- Devnet chain names differ: Phantom `solana:devnet`, MetaMask
  `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`. The app passes the wallet's own name.
- MetaMask problem (7 Dec): MetaMask still checked our devnet transaction on Solana
  Mainnet ("reverted during simulation", Confirm greyed out). So we added:
- Built-in test wallet (src/test-wallet.js): a Solana key created in the browser and
  kept in localStorage, devnet only, no extension. "Get 1 test SOL" button (devnet
  airdrop, often rate-limited → faucet link + Copy address). Best option for the demo.
  NOTE: localhost and the Vercel site have separate storage = separate test wallets.
- Transactions: `@solana/kit`.
- Memo program: devnet said on 7 Dec that the classic SPL Memo `MemoSq4…` does NOT exist
  there ("Attempt to load a program that does not exist"). So src/solana.js asks devnet
  which of three known memo programs exists (MemoSq4…, Memo4c2p… = the new one used by
  `@solana-program/memo` 0.16, Memo1Uhk… = legacy) and uses that one.
- Audit: the RPC only fills in the memo text for memo programs it knows, so for
  transactions without it the Audit page reads the transaction itself (getTransaction).
- Solana kit gives only error NUMBERS on the published site, so errors are detected by
  code (e.g. 7050008 = blockhash not found → automatic retry once, 7050004 = program
  does not exist).
- Only fingerprints on chain. The secret key makes them impossible to guess.
- Entries are stored in the browser (localStorage, per wallet) + the downloaded file.
- UI: no emojis. Estonian blue, seal logo, dark mode (kept from ProofStamp).
- Redesign 7 Dec ("ledger book + official stamp"): big ink stamp in the hero, progress
  rail (wallet → ledger → entries), entry form as a T-account (amount shows on both
  sides), journal styled like a ledger page with a seal in the margin of every sealed
  entry (stamp animation on posting, off with reduced motion), trial balance with debit
  and credit columns and a double rule under the totals, audit rows with intact (green),
  warning (amber), broken (red) or missing seals. Seal graphics: src/seals.js.
- Final polish 16 Dec:
  - Posting progress: Fingerprint → Signed → Sent → Confirmed, each step with its real
    time, and a green bar (#51DC41) that moves only as the real steps finish.
  - "Sealed in 0.9 s": time from sending the transaction to Solana confirming it.
  - Reminder to download the ledger file when it has entries that are not in a
    downloaded file yet (the file is the only full copy).
  - Phone layout: journal and audit rows become cards, buttons stack.
  - Empty form fields (no example texts), "Your company name" placeholder.
  - Friendly "no SOL" message also for devnet's newer InvalidAccountForFee error.
  - Old ProofStamp files (OpenTimestamps library, Bitcoin pages) removed.
  - Demo faucet (src/sponsor.js): a devnet sponsor wallet gives every new built-in
    test wallet 0.02 SOL, because faucet.solana.com now needs a GitHub login. Its key is
    public in the code on purpose (devnet SOL has no value); if it runs dry the app falls
    back to devnet's airdrop. Refill the sponsor at faucet.solana.com. Never for mainnet.

## File structure
- index.html – page layout (Ledger, Audit, How it works)
- src/ledger.js – accounting logic: fingerprints, memo format, audit comparison,
  balances, JSON/CSV export (no Solana code – easy to test)
- src/solana.js – wallet connect, send memo, confirm, read memos, balance, airdrop
- src/test-wallet.js – built-in devnet test wallet
- src/seals.js – seal marks for the ledger margin and audit verdict
- src/app.js + src/ledger.css – tabs + Ledger page
- src/audit.js + src/verify.css – Audit page
- src/style.css + src/theme.js – main styles, dark mode
- src/dots.js – dotted background that moves away from the mouse (redraws only while moving)
- src/network.js – live devnet badge in the header (slot number every 1.5 s)
- src/glow.js – soft glow on cards that follows the mouse
- src/intro.js – opening animation, once per browser session, click or key skips it
- public/favicon.svg – blue seal tab icon

## Tested (7 Dec, in a simulator – devnet itself was not reachable from the build machine)
- Browser test with a test wallet that signs with a real key, against a Solana simulator
  (LiteSVM) that really executes the memo transactions:
  connect, create ledger, 5 entries, cancelled signature (friendly message), reversal,
  balances add up to 0.00, download JSON + CSV, reload keeps the ledger,
  clean audit → ALL ENTRIES VERIFIED,
  tampered file (amount 1,200 → 12,000, row 4 deleted, fake row 7 added) →
  CHANGED / DELETED / NOT ON BLOCKCHAIN on exactly those rows,
  wrong address → NO SEALS FOUND, invalid address → clear error. Dark mode + phone OK.
- Unit tests of the logic incl. REPLACED, SEALED TWICE, POSTED LATE, wrong secret key.

## Tested on real Solana devnet (16 Dec, live site)
- Built-in test wallet: connect, balance, create ledger.
- Posted entries are sealed in about 1 second (measured 0.9 – 1.3 s).
- Reversal (storno) of an entry; trial balance stays balanced.
- Clean audit → ALL ENTRIES VERIFIED.
- Tampered file (amount 1,200 → 12,000, one entry deleted, fake entry added) →
  CHANGED / DELETED / NOT ON BLOCKCHAIN on exactly those rows, the rest stay green.
- Wallet without SOL → friendly message with a faucet link.
- Phone layout and dark mode.

## Demo script
1. Post 5 entries (all green on Audit).
2. Tristan opens the downloaded .json in a text editor, changes 1200.00 → 12000.00 and
   deletes one entry.
3. Audit the edited file: those rows turn red, the rest stay green.
4. Click "View on Solana" to show the original seal and its time on the blockchain.

## Known limits (say them in the presentation)
- Proves entries were not changed after posting – not that they were correct.
- Cannot see transactions that were never posted (compare with bank statements).
- The company must tell the auditor its official wallet address.
- Devnet only (test network). On mainnet one entry would cost a fraction of a cent.
- Public devnet RPC is rate-limited; if Solana does not answer, wait a minute.

## How to run locally
    cd ~/Projects/proofledger
    git pull
    npm install   (once, after new libraries)
    npm run dev   → open http://localhost:5173 in Chrome with Phantom
