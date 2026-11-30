# Stock Saathi

**A mobile-first Voice-to-Inventory assistant for small, owner-operated retail shops in India.**

**▶ Try it live: https://stock-saathi.onrender.com** — works in any browser; on Android Chrome use
"Install app", on iPhone Safari use Share → Add to Home Screen. (Free hosting: the first visit after
a quiet period can take about a minute to wake up, and demo data resets on restart.)

Shopkeepers speak naturally — in English, Hindi, Tamil, or any mix of them — to record sales,
deliveries and corrections, and to ask about their stock. Every change is shown for confirmation
before it is saved, nothing is guessed silently, and everything can be undone.

```
"Aaj 20 packet Maggi stock mein add karo."        → Received: Maggi Noodles +20 packet (24 → 44)
"5 biscuit packet aur 2 tel ke dabbe bech diye."  → 2 sales; asks "How many L in 1 box of Fortune Oil?"
"Kitna Amul butter bacha hai?"                    → "Amul Butter isn't in your stock list yet" + [Add]
"Kaunsa stock pichhle mahine se nahi bik raha?"   → No recorded sales: Colgate, Surf Excel; slow: Tata Tea
"ரெண்டு Maggi vitten" · "दो पैकेट मैगी बेचा"          → Tamil / Hindi script work the same way
```

> **Status — hackathon MVP, working.** Core workflow (speak/type → interpret → clarify → confirm →
> atomic save → visual + spoken confirmation → undo), four screens, three languages, 42 passing
> tests. Runs with **no API keys**. External AI / speech providers are pluggable placeholders
> (provider choice pending). Offline save queue is not implemented yet (see Roadmap).

---

## Quick start with Docker

Requirements: Docker Desktop (or Docker Engine) with Docker Compose v2.

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env`, no API keys: the app starts with the built-in offline
language parser, browser speech recognition, 16 sample kirana products and 40 days of demo history.

```bash
docker compose up -d --build        # run in the background
docker compose logs -f              # follow logs
docker compose down                 # stop (data kept in the "stock-data" volume)
docker compose down -v              # stop AND delete all data
docker compose cp stock-saathi:/app/data/stock-saathi.db ./backup.db   # backup
```

Container: `node:22-alpine`, unprivileged `node` user, SQLite on the `stock-data` volume,
health check on `/api/health`, `restart: unless-stopped`.

### Free public demo on Render

`render.yaml` deploys the same Dockerfile to Render's free plan (HTTPS included, so the PWA
can be installed on phones). In Render: **New → Blueprint →** pick this repo → **Apply**.

Free-plan notes: the service sleeps after ~15 minutes without visitors (the first visit then
takes about a minute to wake), and the free plan has no persistent disk, so the database resets
to the demo data on every restart or redeploy. That is fine for a demo; for real use, attach a
disk (paid) or run it with Docker Compose on any server.

## Local setup without Docker

Requirements: **Node.js 22.13+** (uses the built-in `node:sqlite`; nothing native to compile).

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # auto-restart on changes
npm test           # 42 tests (node:test)
```

## Configuration

Everything is optional — see [`.env.example`](.env.example). Copy it to `.env` only to change a
default. Values that still look like placeholders (`your-…-here`) or are empty count as **unset**.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | HTTP listener |
| `DB_PATH` | `./data/stock-saathi.db` | SQLite file |
| `SEED_DEMO_DATA` | `true` | Sample products + demo history on first run |
| `NLU_PROVIDER` | `rules` | `rules` (offline) or `llm` (placeholder slot) |
| `NLU_API_KEY` / `NLU_MODEL` | — | For the future LLM provider |
| `NLU_TIMEOUT_SECONDS` | `10` | Fall back to the offline parser after this |
| `STT_PROVIDER` | `browser` | `browser`, or server slots `google` / `whisper` / `sarvam` (not integrated) |
| `STT_API_KEY` | — | For a future server-side STT provider |
| `RATE_LIMIT_PER_MINUTE` | `30` | Commands per device per minute |

A selected-but-unconfigured or failing provider never crashes the app: the server logs a warning,
falls back to the default, reports `degraded`/`unavailable` on `/api/health`, and the app shows
"Basic mode".

## Using it on a phone

Browsers allow the microphone only on **HTTPS** or `localhost`.
- On the same computer: `http://localhost:3000`.
- Phone on the shop Wi-Fi: put it behind HTTPS (e.g. a tunnel such as `cloudflared`/`ngrok`, or a
  reverse proxy with a certificate). Over plain `http://<pc-ip>:3000` the app works but voice is
  disabled — typing still works.
- Best on **Chrome for Android**; "Add to Home screen" installs it. Chrome's speech recognition
  usually needs internet; typing and the offline parser do not.
- Demo links can preset the language: `/?lang=hi#/bolo`, `/?lang=ta#/stock`.

---

## Features

**Voice & language**
- Big mic button with live transcript; up to 5 recogniser alternatives are scored against the
  catalogue and the most plausible wins. Text box always available.
- **Free mixing of English, Hindi and Tamil** in Latin, Devanagari or Tamil script — product names,
  brands, number words (`do`, `ரெண்டு`, `aadha`, `dhai sau`), units and retail terms. The language
  setting only selects the speech recogniser and the UI/reply language.
- Accent/recogniser tolerant matching: transliteration between scripts, phonetic keys
  (ga/ka, dh/d, s/sh, vowel length, Tamil final "-u"), suffixes (`Maggiயை`, `maggiyai`).
- Units with exact conversions (g↔kg, ml↔l, dozen→pieces) and pack units (`dabba`, `peti`, `bori`)
  with per-product pack sizes that are asked once and remembered.

**Commands** — stock in (purchase, customer return, free/scheme), stock out (sale, damaged,
expired, returned to supplier, own use), recount / "khatam", set price, stock query, search,
low stock, sales for a period, slow-moving stock, overview. Several items in one sentence.

**Trust & safety**
- Confirmation sheet; every field tagged *said*, *check* (inferred, amber), or *needed* (red).
  Confirm stays disabled until nothing is missing. Quantity and action are never defaulted.
- One clarification question at a time, answerable by tap or voice ("tea wala", "doosra",
  "1 litre", "rehne do"); extra items mid-dialogue ("aur ek Colgate bhi") are added, not misread.
  The draft survives reloads (kept on the phone, re-validated by the server).
- Unknown products: offered with near matches first; created only after confirmation; what was
  said is learned as an alias when the user corrects a match.
- Saves are atomic and idempotent (client request ids); success is shown **only** from rows read
  back after commit; lost responses are resolved by asking the server; every batch can be undone.
- Reports never claim "unsold" on incomplete records (coverage, tracking span, recount drops).

**Screens** — Bolo (mic + conversation), Stock (search, filters, item card with recount/adjust/edit/
history/archive, add item), Khata (ledger by day, undo, CSV export), Overview (products, stock value,
low/out, today, reorder list with WhatsApp share, recent entries, top sellers, slow-moving with
coverage). Settings: app language, voice language (incl. beta Indian languages), spoken replies,
auto-save, shop name, provider status. First-run language picker.

**Low-end friendly** — no framework, no build, no web fonts; ~130 KB of app files uncompressed;
service worker caches the app shell (never API calls).

---

## Architecture

Flat layout (each file is one layer):

| File | Layer |
|---|---|
| `text.js` | Shared text utilities: normalisation, Devanagari/Tamil transliteration, phonetic keys, similarity |
| `nlp.js` | Offline language core: units, trilingual lexicon, tokenizer, number words, product matcher, rule parser, n-best selection, clarification-answer interpreter |
| `assistant.js` | Provider registries (NLU/STT, placeholders), resolver with field provenance, drafts, questions, answers, edits, commit, multilingual replies |
| `store.js` | SQLite schema, catalogue, atomic/idempotent commits, undo, ledger, reports (sales, low stock, slow-moving with coverage, overview) |
| `seed.js` | Demo catalogue (trilingual aliases) and deterministic history |
| `server.js` | Express API, static whitelist, rate limit, JSON errors |
| `index.html`, `styles.css`, `app.js` | Mobile PWA (vanilla JS) |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | PWA shell |
| `app.test.js` | Test suite |

```
Phone (PWA)                                     Server (Node 22 + Express 5)
 mic → browser STT (≤5 alternatives) ──────────► POST /api/commands
 text box ─────────────────────────────────────►   NLU provider (rules | llm placeholder)
                                                     → provider-neutral candidate actions
                                                   Resolver (catalogue match, units, prices,
                                                     provenance said/inferred/missing)
 answers (spoken + shown) ◄──────────────────────   read-only answers
 confirmation sheet ◄────────────────────────────   draft + next question
 tap / voice answer, edits ────────────────────► POST /api/drafts/answer | /edit
 Confirm (client_request_id) ──────────────────► POST /api/drafts/commit → one SQLite transaction
 ✓ toast + speech + Undo ◄───────────────────────   reply built from rows read back
```

Providers only *propose*; the resolver decides what was actually said. That is how "never guess
silently" holds regardless of which AI is plugged in.

### Data model

| Table | Key columns |
|---|---|
| `products` | name (unique, NOCASE), local_names (JSON hi/ta), aliases (JSON, learned), unit, quantity, cost_price, sell_price, low_stock, category, pack_sizes (JSON), archived |
| `batches` | id, client_request_id (UNIQUE → idempotency), raw_text, source, created_at, undone_at |
| `transactions` | batch_id, product_id, action, qty_delta, qty_before, qty_after, unit_price, amount, meta (heard text, conversion, provenance), created_at, undone_at |

### API

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Status and active providers |
| `POST /api/commands` | `{ transcript \| alternatives[], lang }` → `{ answers[], draft, reply, engine }` |
| `POST /api/drafts/answer` | `{ draft, answer: { line_key, field, value } \| { text } }` → updated draft |
| `POST /api/drafts/edit` | `{ draft, line_key, patch }` (action, product_id, quantity, amount, unit_price, pack_size, remove) |
| `POST /api/drafts/commit` | `{ draft, client_request_id }` → stored batch + reply (201; 200 on duplicate) |
| `GET /api/requests/:client_request_id` | Was it saved? (after a lost response) |
| `POST /api/batches/:id/undo` | Undo a batch |
| `POST /api/adjust` | Manual recount/adjust (same atomic path) |
| `GET/POST /api/products`, `GET/PATCH /api/products/:id` | Catalogue |
| `GET /api/transactions` | Ledger (`?format=csv` to export) |
| `GET /api/overview`, `/api/reports/sales?days=`, `/api/reports/slow-moving?days=` | Reports |
| `POST /api/stt/transcribe` | Server STT slot → `503 stt_unavailable` until a provider is integrated |

Errors: `{ "error": { "code", "message", "details?" } }`.

---

## Future API integration

### Language understanding (`assistant.js` → `NLU_PROVIDERS`)

Implement the `llm` slot (or add another entry):

```js
{
  name: 'llm',
  isConfigured: (env) => !isPlaceholder(env.NLU_API_KEY) && !isPlaceholder(env.NLU_MODEL),
  async interpret({ transcript, alternatives, lang, catalog, signal }) {
    // Call the API (server-side only). Return provider-neutral candidate actions:
    return { transcript, actions: [/* CandidateAction */] };
  },
}
```

`CandidateAction` (same shape the offline parser produces):

```js
{
  intent: 'change' | 'query_stock' | 'search' | 'low_stock' | 'sales_summary' |
          'slow_moving' | 'overview' | 'cancel' | 'unknown',
  action: 'sale' | 'purchase' | 'customer_return' | 'free_in' | 'damaged' | 'expired' |
          'supplier_return' | 'own_use' | 'recount' | 'set_price' | null,   // null = not stated
  product_heard: 'maggi',      // exactly what was said — the resolver matches it
  product_id: 12 | null,       // suggestion only, verified by the resolver
  quantity: 2 | null,          // null if not stated — never invent
  unit_heard: 'packet' | null,
  price: 15 | null, price_kind: 'per_unit' | 'total' | null, price_type: 'sell' | 'cost' | null,
  period_days: 30 | null, query: 'amul' | null
}
```

Timeouts, errors, missing keys and malformed output automatically fall back to the offline parser
(with a 60 s cool-down) and show as `degraded` on `/api/health`. Recommended for any LLM: structured
JSON output, low-latency settings, prompt caching for instructions + catalogue, keys only on the
server. Candidates (decision pending): Anthropic Claude (Opus / Sonnet / Haiku), other hosted LLMs,
or a self-hosted model.

### Speech-to-text (`assistant.js` → `STT_PROVIDERS`, `server.js` → `/api/stt/transcribe`)

Slots exist for `google`, `whisper`, `sarvam`. Implement
`transcribe(audioBuffer, { mimeType, lang, phraseHints, signal }) → { alternatives: [{ text, confidence }] }`
and have the phone record + upload when `/api/health` reports a server-side STT provider.
`phraseHints` should carry product names/aliases. Candidates (decision pending): Google Cloud
Speech-to-Text, OpenAI Whisper, Sarvam AI / AI4Bharat IndicConformer.

---

## Testing

```bash
npm test
```

42 tests covering: the requirement example commands; mixed-script commands; price per unit vs
total; negation ("Maggi nahi bika" never sells); matcher traps ("Amul butter" ≠ Amul Milk, "Tata"
asks, Parle-G ≠ grams); provenance ("Maggi becha" never assumes 1, "5 Maggi" never preselects
Sold); clarification with context; unknown-product flow; idempotent commits; rollback; undo;
losses ≠ revenue; slow-moving coverage rules; and resilience (no `.env`, placeholder keys, failing
provider, full HTTP round-trip, private files not served).

## Roadmap

1. ✅ Core workflow, screens, three languages, tests, Docker files
2. Offline save queue with honest "saved on phone, pending sync" + in-browser parser
3. Stock-count mode, hold-to-talk, onboarding practice mode
4. Chosen NLU and STT provider integrations
5. Multi-user / login, per-device names in the Khata

## License

See [LICENSE](LICENSE).
