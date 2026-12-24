# Edutube API

TypeScript Express server backed by MongoDB. pm2 runs the compiled `dist/server.js` output.

## Build and run

```sh
npm install
npm run build
cp .env.example .env # fill in API_KEY and MONGODB_URI
./node_modules/.bin/pm2 start ecosystem.config.js
```

For an existing process, run `npm run build` and then
`./node_modules/.bin/pm2 restart edutube-api --update-env`.

## API

- `POST /api/register` creates a user or restores one using the persistent `edutube_user` cookie. An existing `apiKey` can be supplied to validate/re-link it.
- `GET /api/quota` and `POST /api/chat` / `POST /api/quiz` require `x-api-key`.
- Quiz reservations are atomic. The remaining quota resets to 10 at 00:00 UTC; failed generation refunds the reservation.

The installation cookie lasts one year. The extension also writes it through the Chrome cookies API so reinstalling does not intentionally create a fresh quota identity.

## SOL payments

The extension settings panel can create a fixed-amount purchase session, which starts listening automatically. The server listens for native SOL transfers to `SOL_PAYMENT_ADDRESS` and credits **1,000 credits per SOL** after the transaction reaches finalized commitment. Fractional credits are rounded down; for example, 1.5 million lamports (0.0015 SOL) credits one credit.

- `GET /api/payments/sol/config` returns the public recipient and conversion rate.
- `GET /api/credits` returns the authenticated user's credit balance.
- `POST /api/payments/sol/sessions` with `{ "credits": 1000 }` creates an exact-amount session. An empty JSON object creates a listen-only session for any whole-credit amount.
- `GET /api/payments/sol/sessions` lists the authenticated user's open sessions.
- `DELETE /api/payments/sol/sessions/:id` cancels an open session.

Purchase sessions require the exact amount and their one-time memo. Listen-only payments use the confirmed lamport amount; a memo-less payment is attributed only when exactly one eligible listen-only session is active. API keys are never accepted as memos because Solana memos are public. Payments are recorded by signature and user credit updates are atomic, so polling retries and restarts do not award them twice. Session attribution uses the transaction block time, allowing a payment made before expiry to be recovered after the listener was offline.

Configure these values in `server/.env` (see `.env.example`):

```sh
SOL_PAYMENT_ADDRESS=3ve9ypAnmiFvFk41PPfkHZxWH2dpDGmrFEZXHnJ8VQuh
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
SOL_PAYMENT_POLL_INTERVAL_MS=15000
SOL_PAYMENT_SESSION_MINUTES=15
```

Use a dedicated RPC provider in production if public RPC rate limits are a concern. The listener polls finalized RPC data; it does not trust transaction details supplied by the extension. No wallet private key is stored by the extension or server.
