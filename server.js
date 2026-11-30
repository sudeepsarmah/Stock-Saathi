// HTTP API + static app. Starts with zero configuration: no API keys needed.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Store, HttpError } from './store.js';
import { Providers, interpret, answerDraft, editDraft, commitDraft, replyForBatch, pickLang } from './assistant.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(ROOT, '.env')); // optional
} catch {
  /* no .env — defaults apply */
}

// Only these files are ever served to the browser — server code and data stay private.
const PUBLIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/icon-maskable-192.png': ['icon-maskable-192.png', 'image/png'],
  '/icon-maskable-512.png': ['icon-maskable-512.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
};

function rateLimiter(perMinute) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.get('x-device-id') || req.ip;
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
    if (list.length >= perMinute) return next(new HttpError(429, 'rate_limited', 'Too many commands — please wait a moment.'));
    list.push(now);
    hits.set(key, list);
    if (hits.size > 5000) hits.clear();
    next();
  };
}

const toCsv = (rows) => {
  const cols = ['created_at', 'product_name', 'action', 'qty_delta', 'qty_after', 'unit_price', 'amount', 'raw_text', 'source', 'undone_at'];
  const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
};

export function createApp({ store, providers, env = process.env }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '200kb' }));
  const limit = rateLimiter(Number(env.RATE_LIMIT_PER_MINUTE) || 30);
  const lang = (req) => pickLang(req.body?.lang || req.query.lang);

  // ── Static app ──
  for (const [route, [file, type]] of Object.entries(PUBLIC_FILES)) {
    app.get(route, (req, res, next) => {
      const fp = path.join(ROOT, file);
      if (!fs.existsSync(fp)) return next();
      res.type(type).set('Cache-Control', file === 'sw.js' || file.endsWith('.html') ? 'no-cache' : 'public, max-age=300');
      res.sendFile(fp);
    });
  }

  // ── Health ──
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, version: '0.1.0', providers: providers.health(), products: store.allProducts().length, time: new Date().toISOString() });
  });

  // ── Voice / text commands ──
  app.post('/api/commands', limit, async (req, res) => {
    const { transcript, alternatives } = req.body || {};
    res.json(await interpret({ transcript, alternatives, lang: lang(req), store, providers }));
  });
  app.post('/api/drafts/answer', limit, (req, res) => {
    res.json({ draft: answerDraft({ draft: req.body?.draft, answer: req.body?.answer || {}, store }) });
  });
  app.post('/api/drafts/edit', (req, res) => {
    res.json({ draft: editDraft({ draft: req.body?.draft, line_key: req.body?.line_key, patch: req.body?.patch, store }) });
  });
  app.post('/api/drafts/commit', (req, res) => {
    const r = commitDraft({ draft: req.body?.draft, client_request_id: req.body?.client_request_id, source: req.body?.source === 'text' ? 'text' : 'voice', store });
    res.status(r.duplicate ? 200 : 201).json(r);
  });
  /** Outcome check after a lost response: was this request saved? */
  app.get('/api/requests/:id', (req, res) => {
    const b = store.findBatchByRequest(req.params.id);
    res.json(b ? { saved: true, ...b, reply: replyForBatch(b, lang(req)) } : { saved: false });
  });
  app.post('/api/batches/:id/undo', (req, res) => {
    res.json(store.undo(req.params.id));
  });

  // ── Manual stock changes (recount, adjust) — same atomic, idempotent path ──
  app.post('/api/adjust', (req, res) => {
    const { client_request_id, product_id, action, quantity, unit_price, amount } = req.body || {};
    const r = store.commit({ client_request_id, source: 'manual', raw_text: null, lines: [{ action, product_id, quantity, unit_price, amount }] });
    res.status(r.duplicate ? 200 : 201).json({ ...r, reply: replyForBatch(r, lang(req)) });
  });

  // ── Catalogue ──
  app.get('/api/products', (req, res) => {
    res.json({ products: store.listProducts({ q: String(req.query.q || '').slice(0, 100), filter: String(req.query.filter || 'all') }) });
  });
  app.get('/api/products/:id', (req, res) => {
    const p = store.getProduct(req.params.id);
    if (!p) throw new HttpError(404, 'product_not_found', 'Product not found.');
    res.json({ product: p, history: store.transactions({ product_id: p.id, limit: 20 }) });
  });
  app.post('/api/products', (req, res) => {
    const { client_request_id, quantity, ...fields } = req.body || {};
    const r = store.commit({ client_request_id, source: 'manual', lines: [{ action: 'recount', new_product: fields, quantity: Number(quantity) || 0 }] });
    res.status(201).json(r);
  });
  app.patch('/api/products/:id', (req, res) => {
    res.json({ product: store.updateProduct(req.params.id, req.body || {}) });
  });

  // ── Ledger & reports ──
  app.get('/api/transactions', (req, res) => {
    const rows = store.transactions({ limit: req.query.limit, before: req.query.before, product_id: req.query.product_id, action: req.query.action, days: req.query.days });
    if (req.query.format === 'csv') return res.type('text/csv').attachment('khata.csv').send(toCsv(rows));
    res.json({ transactions: rows });
  });
  app.get('/api/overview', (req, res) => res.json(store.overview()));
  app.get('/api/reports/sales', (req, res) => res.json(store.salesSummary(Math.min(Math.max(Number(req.query.days) || 1, 1), 365))));
  app.get('/api/reports/slow-moving', (req, res) => res.json(store.slowMoving(Math.min(Math.max(Number(req.query.days) || 30, 7), 365))));

  // ── Server-side speech-to-text slot ──
  app.post('/api/stt/transcribe', express.raw({ type: () => true, limit: '10mb' }), (req, res) => {
    const stt = providers.stt();
    if (!stt.serverSide) throw new HttpError(503, 'stt_unavailable', 'No server speech-to-text provider is configured — use the phone\'s voice input or type.');
    throw new HttpError(501, 'stt_not_implemented', `STT provider "${stt.name}" is not integrated yet.`);
  });

  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Unknown API route.' } }));

  // ── Errors: always a clear JSON message, never a crash or stack trace ──
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') err = new HttpError(400, 'bad_json', 'Request body is not valid JSON.');
    const status = err.status && err.status < 600 ? err.status : 500;
    if (!(err instanceof HttpError) && status >= 500) console.error('[error]', err);
    res.status(status).json({ error: { code: err.code || 'server_error', message: err instanceof HttpError || status < 500 ? err.message : 'Something went wrong. Nothing was saved.', details: err.details } });
  });
  return app;
}

// ── Start when run directly ──
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const env = process.env;
  const store = new Store({ dbPath: env.DB_PATH || path.join(ROOT, 'data', 'stock-saathi.db'), seed: env.SEED_DEMO_DATA !== 'false' });
  const providers = new Providers(env);
  const port = Number(env.PORT) || 3000;
  const host = env.HOST || '0.0.0.0';
  createApp({ store, providers, env }).listen(port, host, () => {
    const h = providers.health();
    console.log(`Stock Saathi running on http://localhost:${port}  (NLU: ${h.nlu.active}, STT: ${h.stt.active})`);
  });
  process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
}
