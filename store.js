// Data layer: SQLite schema, catalogue, atomic + idempotent commits, undo,
// ledger and reports. Uses Node's built-in node:sqlite (no native deps).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildIndex, searchProducts, ACTIONS_IN, ACTIONS_OUT, UNITS } from './nlp.js';
import { normalize, round } from './text.js';
import { SEED_PRODUCTS, seedHistory } from './seed.js';

const DAY = 86_400_000;
const IST_OFFSET = 330 * 60_000;
/** Calendar day in India (UTC+05:30) for an ISO timestamp. */
export const istDay = (iso) => new Date(Date.parse(iso) + IST_OFFSET).toISOString().slice(0, 10);
export const startOfIstDay = (ms) => {
  const d = new Date(ms + IST_OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST_OFFSET;
};

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  local_names TEXT NOT NULL DEFAULT '{}',
  aliases TEXT NOT NULL DEFAULT '[]',
  unit TEXT NOT NULL DEFAULT 'piece',
  quantity REAL NOT NULL DEFAULT 0,
  cost_price REAL,
  sell_price REAL,
  low_stock REAL NOT NULL DEFAULT 5,
  category TEXT,
  pack_sizes TEXT NOT NULL DEFAULT '{}',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  client_request_id TEXT UNIQUE,
  raw_text TEXT,
  source TEXT NOT NULL DEFAULT 'voice',
  created_at TEXT NOT NULL,
  undone_at TEXT
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id),
  product_id INTEGER REFERENCES products(id),
  product_name TEXT NOT NULL,
  action TEXT NOT NULL,
  qty_delta REAL NOT NULL DEFAULT 0,
  qty_before REAL,
  qty_after REAL,
  unit_price REAL,
  amount REAL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  undone_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tx_product_time ON transactions(product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tx_time ON transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_tx_batch ON transactions(batch_id);
`;

const parse = (s, fallback) => {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
};
const rowToProduct = (r) =>
  r && {
    ...r,
    local_names: parse(r.local_names, {}),
    aliases: parse(r.aliases, []),
    pack_sizes: parse(r.pack_sizes, {}),
    archived: Boolean(r.archived),
  };
const rowToTx = (r) => r && { ...r, meta: parse(r.meta, {}) };
const plain = (o) => (o ? JSON.parse(JSON.stringify(o)) : o); // strip null prototypes from node:sqlite rows

export const stockState = (p) => (p.quantity < 0 ? 'negative' : p.quantity === 0 ? 'out' : p.quantity <= p.low_stock ? 'low' : 'ok');

const finite = (v) => v != null && v !== '' && Number.isFinite(Number(v));
const num = (v) => (finite(v) ? Number(v) : null);

export class Store {
  constructor({ dbPath = ':memory:', seed = false, now = () => Date.now() } = {}) {
    if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.now = now;
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    this.db.exec(SCHEMA);
    this._index = null;
    if (seed && this.db.prepare('SELECT COUNT(*) AS n FROM products').get().n === 0) this.seed();
  }

  iso(ms = this.now()) {
    return new Date(ms).toISOString();
  }

  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this._index = null;
    }
  }

  // ───────────── Catalogue ─────────────
  allProducts({ includeArchived = false } = {}) {
    const rows = this.db.prepare(`SELECT * FROM products ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY name`).all();
    return rows.map((r) => plain(rowToProduct(r)));
  }

  getProduct(id) {
    return plain(rowToProduct(this.db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id))));
  }

  index() {
    if (!this._index) this._index = buildIndex(this.allProducts());
    return this._index;
  }

  listProducts({ q = '', filter = 'all' } = {}) {
    let list = filter === 'archived' ? this.allProducts({ includeArchived: true }).filter((p) => p.archived) : q ? searchProducts(q, this.index(), { limit: 200 }) : this.allProducts();
    const since = this.now() - 7 * DAY;
    if (filter === 'low') list = list.filter((p) => stockState(p) === 'low');
    else if (filter === 'out') list = list.filter((p) => ['out', 'negative'].includes(stockState(p)));
    else if (filter === 'recent') list = list.filter((p) => Date.parse(p.created_at) >= since);
    return list.map((p) => ({ ...p, state: stockState(p) }));
  }

  _validateProductFields(d, { partial = false } = {}) {
    const out = {};
    if (d.name !== undefined || !partial) {
      const name = String(d.name ?? '').trim().replace(/\s+/g, ' ');
      if (!name || name.length > 80) throw new HttpError(400, 'invalid_name', 'Product name is required (max 80 characters).');
      out.name = name;
    }
    if (d.unit !== undefined || !partial) {
      if (!UNITS.includes(d.unit)) throw new HttpError(400, 'invalid_unit', `Unit must be one of: ${UNITS.join(', ')}.`);
      out.unit = d.unit;
    }
    for (const k of ['cost_price', 'sell_price', 'low_stock']) {
      if (d[k] === undefined) continue;
      if (d[k] === null || d[k] === '') {
        if (k === 'low_stock') throw new HttpError(400, 'invalid_low_stock', 'Low-stock level must be a number.');
        out[k] = null;
        continue;
      }
      if (!finite(d[k]) || Number(d[k]) < 0) throw new HttpError(400, `invalid_${k}`, `${k} must be a non-negative number.`);
      out[k] = Number(d[k]);
    }
    if (d.category !== undefined) out.category = d.category ? String(d.category).slice(0, 40) : null;
    if (d.local_names !== undefined) out.local_names = JSON.stringify(Object.fromEntries(Object.entries(d.local_names || {}).filter(([, v]) => v).map(([k, v]) => [k, String(v).slice(0, 80)])));
    if (d.aliases !== undefined) out.aliases = JSON.stringify([...new Set((d.aliases || []).map((a) => String(a).trim()).filter(Boolean))].slice(0, 50));
    if (d.pack_sizes !== undefined) {
      const ps = {};
      for (const [u, v] of Object.entries(d.pack_sizes || {})) if (UNITS.includes(u) && finite(v) && Number(v) > 0) ps[u] = Number(v);
      out.pack_sizes = JSON.stringify(ps);
    }
    if (d.archived !== undefined) out.archived = d.archived ? 1 : 0;
    return out;
  }

  _assertNameFree(name, exceptId = null) {
    const clash = this.allProducts({ includeArchived: true }).find(
      (p) => p.id !== exceptId && (normalize(p.name).replace(/\s/g, '') === normalize(name).replace(/\s/g, '') || p.aliases.some((a) => normalize(a) === normalize(name))),
    );
    if (clash) throw new HttpError(409, 'duplicate_product', `"${name}" already exists as "${clash.name}".`, { product_id: clash.id });
  }

  _insertProduct(d) {
    const f = this._validateProductFields(d);
    this._assertNameFree(f.name);
    const ts = this.iso();
    const r = this.db
      .prepare(
        `INSERT INTO products (name, local_names, aliases, unit, quantity, cost_price, sell_price, low_stock, category, pack_sizes, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(f.name, f.local_names ?? '{}', f.aliases ?? '[]', f.unit, f.cost_price ?? null, f.sell_price ?? null, f.low_stock ?? 5, f.category ?? null, f.pack_sizes ?? '{}', ts, ts);
    return this.getProduct(r.lastInsertRowid);
  }

  /** Edit catalogue fields. Quantity is never edited here — use a recount (ledgered). */
  updateProduct(id, patch) {
    const p = this.getProduct(id);
    if (!p) throw new HttpError(404, 'product_not_found', 'Product not found.');
    if ('quantity' in patch) throw new HttpError(400, 'use_recount', 'Change stock with a recount so it is recorded in the Khata.');
    if (patch.unit && patch.unit !== p.unit) throw new HttpError(400, 'unit_change_unsupported', 'Changing the unit is not supported in this version.');
    const f = this._validateProductFields(patch, { partial: true });
    if (f.name) this._assertNameFree(f.name, p.id);
    const keys = Object.keys(f);
    if (!keys.length) return p;
    return this.tx(() => {
      const batchId = this._newBatch({ raw_text: null, source: 'manual' });
      this.db.prepare(`UPDATE products SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => f[k]), this.iso(), p.id);
      const after = this.getProduct(p.id);
      const changed = Object.fromEntries(keys.map((k) => [k, { before: p[k], after: after[k] }]));
      this._insertTx({ batchId, product: after, action: 'edit', meta: { changed } });
      return after;
    });
  }

  // ───────────── Ledger primitives ─────────────
  _newBatch({ raw_text, source, client_request_id = null }) {
    const id = crypto.randomUUID();
    this.db.prepare('INSERT INTO batches (id, client_request_id, raw_text, source, created_at) VALUES (?, ?, ?, ?, ?)').run(id, client_request_id, raw_text ?? null, source || 'voice', this.iso());
    return id;
  }

  _insertTx({ batchId, product, action, qtyDelta = 0, before = null, after = null, unitPrice = null, amount = null, meta = {} }) {
    this.db
      .prepare(
        `INSERT INTO transactions (batch_id, product_id, product_name, action, qty_delta, qty_before, qty_after, unit_price, amount, meta, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(batchId, product.id, product.name, action, round(qtyDelta, 4), before, after, unitPrice, amount != null ? round(amount, 2) : null, JSON.stringify(meta), this.iso());
  }

  _setQty(product, qty) {
    this.db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(round(qty, 4), this.iso(), product.id);
  }

  _addAlias(product, alias) {
    const a = String(alias || '').trim();
    if (!a || a.length > 60) return;
    const p = this.getProduct(product.id);
    const norm = normalize(a);
    if (normalize(p.name) === norm || p.aliases.some((x) => normalize(x) === norm)) return;
    // Do not learn an alias that already belongs to another product.
    if (this.allProducts().some((o) => o.id !== p.id && (normalize(o.name) === norm || o.aliases.some((x) => normalize(x) === norm)))) return;
    this.db.prepare('UPDATE products SET aliases = ? WHERE id = ?').run(JSON.stringify([...p.aliases, a]), p.id);
  }

  // ───────────── Commit (the only way stock changes) ─────────────
  /**
   * Apply confirmed lines atomically. Idempotent per client_request_id: a retry
   * returns the original result instead of writing twice.
   * Each line: { action, product_id | new_product:{name,unit,...}, quantity, unit_price?, amount?,
   *              price_type?, learn_alias?, remember_pack?:{unit,size} }
   */
  commit({ client_request_id, raw_text = null, source = 'voice', lines }) {
    if (!client_request_id || typeof client_request_id !== 'string' || client_request_id.length > 100) throw new HttpError(400, 'missing_request_id', 'client_request_id is required.');
    const existing = this.db.prepare('SELECT id FROM batches WHERE client_request_id = ?').get(client_request_id);
    if (existing) return { ...this.getBatch(existing.id), duplicate: true };
    if (!Array.isArray(lines) || !lines.length) throw new HttpError(400, 'no_lines', 'Nothing to save.');
    if (lines.length > 30) throw new HttpError(400, 'too_many_lines', 'Too many lines in one entry.');

    const batchId = this.tx(() => {
      const id = this._newBatch({ raw_text: raw_text ? String(raw_text).slice(0, 500) : null, source, client_request_id });
      lines.forEach((line, i) => this._applyLine(id, line, i));
      return id;
    });
    return { ...this.getBatch(batchId), duplicate: false };
  }

  _applyLine(batchId, line, i) {
    const where = `Line ${i + 1}`;
    const action = line.action;
    const valid = [...ACTIONS_IN, ...ACTIONS_OUT, 'recount', 'set_price'];
    if (!valid.includes(action)) throw new HttpError(400, 'invalid_action', `${where}: choose what happened (sold, received, …).`);

    let product = line.product_id != null ? this.getProduct(line.product_id) : null;
    if (line.product_id != null && (!product || product.archived)) throw new HttpError(409, 'product_not_found', `${where}: product no longer exists.`);
    if (!product) {
      if (!line.new_product) throw new HttpError(400, 'missing_product', `${where}: choose a product.`);
      if (!['purchase', 'free_in', 'recount', 'sale', 'customer_return'].includes(action)) throw new HttpError(400, 'invalid_new_product', `${where}: new products can only be created with stock in, a sale or a count.`);
      product = this._insertProduct(line.new_product);
      this._insertTx({ batchId, product, action: 'create', meta: { from_text: line.new_product.heard || null } });
    }

    if (line.learn_alias) this._addAlias(product, line.learn_alias);
    if (line.remember_pack && UNITS.includes(line.remember_pack.unit) && finite(line.remember_pack.size) && Number(line.remember_pack.size) > 0) {
      const ps = { ...product.pack_sizes, [line.remember_pack.unit]: Number(line.remember_pack.size) };
      this.db.prepare('UPDATE products SET pack_sizes = ? WHERE id = ?').run(JSON.stringify(ps), product.id);
    }
    product = this.getProduct(product.id);

    if (action === 'set_price') {
      const price = num(line.unit_price);
      if (price == null || price < 0) throw new HttpError(400, 'missing_price', `${where}: enter the price.`);
      const field = line.price_type === 'cost' ? 'cost_price' : 'sell_price';
      const before = product[field];
      this.db.prepare(`UPDATE products SET ${field} = ?, updated_at = ? WHERE id = ?`).run(price, this.iso(), product.id);
      this._insertTx({ batchId, product, action, unitPrice: price, meta: { price_type: field, before, after: price } });
      return;
    }

    const qty = num(line.quantity);
    if (qty == null || qty < 0 || (action !== 'recount' && qty === 0) || qty > 1e6) throw new HttpError(400, 'missing_quantity', `${where}: enter a valid quantity.`);
    const before = product.quantity;
    let delta = 0;
    if (action === 'recount') delta = qty - before;
    else if (ACTIONS_IN.has(action)) delta = qty;
    else delta = -qty;
    const after = round(before + delta, 4);

    let unitPrice = num(line.unit_price);
    let amount = num(line.amount);
    if (action === 'free_in') {
      unitPrice = 0;
      amount = 0;
    } else if (action !== 'recount') {
      const ref = action === 'sale' || action === 'customer_return' ? product.sell_price : product.cost_price;
      if (amount == null && unitPrice == null && ref != null) unitPrice = ref;
      if (amount == null && unitPrice != null) amount = unitPrice * qty;
      if (unitPrice == null && amount != null) unitPrice = round(amount / qty, 2);
    } else {
      unitPrice = null;
      amount = null;
    }
    this._setQty(product, after);
    this._insertTx({ batchId, product, action, qtyDelta: delta, before, after, unitPrice, amount, meta: line.meta || {} });
  }

  getBatch(id) {
    const batch = plain(this.db.prepare('SELECT * FROM batches WHERE id = ?').get(id));
    if (!batch) return null;
    const transactions = this.db.prepare('SELECT * FROM transactions WHERE batch_id = ? ORDER BY id').all(id).map((r) => plain(rowToTx(r)));
    const ids = [...new Set(transactions.map((t) => t.product_id).filter(Boolean))];
    const products = ids.map((pid) => this.getProduct(pid)).map((p) => ({ ...p, state: stockState(p) }));
    return { batch, transactions, products };
  }

  findBatchByRequest(client_request_id) {
    const row = this.db.prepare('SELECT id FROM batches WHERE client_request_id = ?').get(String(client_request_id));
    return row ? this.getBatch(row.id) : null;
  }

  /** Reverse a batch exactly. The ledger keeps both — nothing is deleted. */
  undo(batchId) {
    const b = this.getBatch(batchId);
    if (!b) throw new HttpError(404, 'batch_not_found', 'Entry not found.');
    if (b.batch.undone_at) throw new HttpError(409, 'already_undone', 'This entry was already undone.');
    this.tx(() => {
      const ts = this.iso();
      for (const t of [...b.transactions].reverse()) {
        const p = t.product_id ? this.getProduct(t.product_id) : null;
        if (!p) continue;
        if (t.action === 'set_price') this.db.prepare(`UPDATE products SET ${t.meta.price_type} = ? WHERE id = ?`).run(t.meta.before ?? null, p.id);
        else if (t.action === 'create') this.db.prepare('UPDATE products SET archived = 1 WHERE id = ?').run(p.id);
        else if (t.action === 'edit') {
          const keys = Object.keys(t.meta.changed || {});
          const val = (k, v) => (['local_names', 'aliases', 'pack_sizes'].includes(k) ? JSON.stringify(v) : k === 'archived' ? (v ? 1 : 0) : v);
          if (keys.length) this.db.prepare(`UPDATE products SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => val(k, t.meta.changed[k].before)), p.id);
        } else if (t.qty_delta) this._setQty(p, p.quantity - t.qty_delta);
      }
      this.db.prepare('UPDATE batches SET undone_at = ? WHERE id = ?').run(ts, batchId);
      this.db.prepare('UPDATE transactions SET undone_at = ? WHERE batch_id = ?').run(ts, batchId);
    });
    return this.getBatch(batchId);
  }

  // ───────────── Ledger queries ─────────────
  transactions({ limit = 50, before = null, product_id = null, action = null, days = null } = {}) {
    const where = ["t.action NOT IN ('edit')"];
    const args = [];
    if (before) where.push('t.id < ?') && args.push(Number(before));
    if (product_id) where.push('t.product_id = ?') && args.push(Number(product_id));
    if (action) where.push('t.action = ?') && args.push(String(action));
    if (days) where.push('t.created_at >= ?') && args.push(this.iso(this.now() - Number(days) * DAY));
    args.push(Math.min(Number(limit) || 50, 500));
    return this.db
      .prepare(`SELECT t.*, b.raw_text, b.source FROM transactions t JOIN batches b ON b.id = t.batch_id WHERE ${where.join(' AND ')} ORDER BY t.id DESC LIMIT ?`)
      .all(...args)
      .map((r) => plain(rowToTx(r)));
  }

  // ───────────── Reports ─────────────
  coverage(days) {
    const since = this.iso(this.now() - days * DAY);
    const rows = this.db.prepare("SELECT created_at FROM transactions WHERE undone_at IS NULL AND created_at >= ? AND action NOT IN ('edit','create')").all(since);
    const active = Math.min(days, new Set(rows.map((r) => istDay(r.created_at))).size);
    return { days, active_days: active, ratio: round(active / days, 2) };
  }

  salesSummary(days = 1) {
    const since = days <= 1 ? startOfIstDay(this.now()) : this.now() - days * DAY;
    const rows = this.db
      .prepare("SELECT action, product_id, product_name, qty_delta, amount FROM transactions WHERE undone_at IS NULL AND created_at >= ? AND action IN ('sale','customer_return','purchase','damaged','expired')")
      .all(this.iso(since));
    let sales = 0;
    let entries = 0;
    let purchases = 0;
    let losses = 0;
    let unpriced = 0;
    const top = new Map();
    for (const r of rows) {
      if (r.action === 'sale') {
        entries++;
        if (r.amount == null) unpriced++;
        sales += r.amount || 0;
        const t = top.get(r.product_id) || { product_id: r.product_id, name: r.product_name, qty: 0, amount: 0 };
        t.qty += -r.qty_delta;
        t.amount += r.amount || 0;
        top.set(r.product_id, t);
      } else if (r.action === 'customer_return') sales -= r.amount || 0;
      else if (r.action === 'purchase') purchases += r.amount || 0;
      else losses += r.amount || 0;
    }
    return {
      days,
      sales: round(sales, 2),
      entries,
      unpriced_entries: unpriced,
      purchases: round(purchases, 2),
      losses: round(losses, 2),
      top: [...top.values()].sort((a, b) => b.amount - a.amount || b.qty - a.qty).slice(0, 5),
      coverage: days > 1 ? this.coverage(days) : null,
    };
  }

  lowStock() {
    return this.allProducts()
      .map((p) => ({ ...p, state: stockState(p) }))
      .filter((p) => p.state !== 'ok')
      .sort((a, b) => a.quantity / (a.low_stock || 1) - b.quantity / (b.low_stock || 1))
      .map((p) => ({ ...p, reorder_qty: Math.max(0, Math.ceil(p.low_stock * 2 - p.quantity)) }));
  }

  /**
   * Slow-moving stock from RECORDED sales only, with completeness checks:
   * shop-wide coverage, per-product tracking span and downward recounts
   * (which signal unrecorded sales). Never claims "unsold" on thin data.
   */
  slowMoving(days = 30, { minCoverage = 0.8, slowDays = 60 } = {}) {
    const coverage = this.coverage(days);
    if (coverage.ratio < minCoverage) return { status: 'insufficient_records', days, coverage, no_sales: [], slow: [], cant_tell: [], excluded_new: [] };
    const sinceMs = this.now() - days * DAY;
    const since = this.iso(sinceMs);
    const stats = this.db.prepare(
      `SELECT
         SUM(CASE WHEN action = 'sale' THEN -qty_delta ELSE 0 END) AS sold,
         SUM(CASE WHEN action = 'recount' AND qty_delta < 0 THEN 1 ELSE 0 END) AS drops,
         MAX(CASE WHEN action = 'sale' THEN created_at END) AS last_sold_in_period
       FROM transactions WHERE product_id = ? AND undone_at IS NULL AND created_at >= ?`,
    );
    const lastSale = this.db.prepare("SELECT MAX(created_at) AS t FROM transactions WHERE product_id = ? AND action = 'sale' AND undone_at IS NULL");
    const out = { status: 'ok', days, coverage, no_sales: [], slow: [], cant_tell: [], excluded_new: [] };
    for (const p of this.allProducts()) {
      if (p.quantity <= 0) continue;
      const tied = round(p.quantity * (p.cost_price ?? p.sell_price ?? 0), 2);
      const base = { id: p.id, name: p.name, local_names: p.local_names, unit: p.unit, quantity: p.quantity, money_tied: tied, last_sold: lastSale.get(p.id).t };
      if (Date.parse(p.created_at) > sinceMs) {
        out.excluded_new.push(base);
        continue;
      }
      const s = stats.get(p.id, since);
      if (s.drops > 0) {
        out.cant_tell.push({ ...base, reason: 'recount_drop' });
        continue;
      }
      const sold = s.sold || 0;
      if (sold === 0) out.no_sales.push({ ...base, sold: 0 });
      else {
        const daysOfStock = Math.round(p.quantity / (sold / days));
        if (daysOfStock > slowDays) out.slow.push({ ...base, sold, days_of_stock: daysOfStock });
      }
    }
    out.no_sales.sort((a, b) => b.money_tied - a.money_tied);
    out.slow.sort((a, b) => b.money_tied - a.money_tied);
    return out;
  }

  overview() {
    const products = this.allProducts().map((p) => ({ ...p, state: stockState(p) }));
    const count = (s) => products.filter((p) => p.state === s).length;
    return {
      total_products: products.length,
      stock_value_cost: round(products.reduce((s, p) => s + Math.max(0, p.quantity) * (p.cost_price ?? 0), 0), 2),
      stock_value_sell: round(products.reduce((s, p) => s + Math.max(0, p.quantity) * (p.sell_price ?? 0), 0), 2),
      low: count('low'),
      out: count('out'),
      negative: count('negative'),
      low_items: this.lowStock().slice(0, 10),
      today: this.salesSummary(1),
      recent: this.transactions({ limit: 5 }),
      slow: this.slowMoving(30),
    };
  }

  // ───────────── Demo data ─────────────
  seed() {
    const realNow = this.now;
    const created = this.now() - 45 * DAY;
    this.now = () => created;
    const byName = {};
    this.tx(() => {
      const batchId = this._newBatch({ raw_text: 'Opening stock', source: 'manual' });
      for (const s of SEED_PRODUCTS) {
        const p = this._insertProduct({ name: s.name, local_names: s.local, aliases: s.aliases, unit: s.unit, cost_price: s.cost, sell_price: s.sell, low_stock: s.low, category: s.category });
        this._insertTx({ batchId, product: p, action: 'create' });
        byName[s.name] = { ...p, target: s.quantity };
      }
    });
    // Replay a deterministic history of recorded sales and deliveries that ends at each product's target stock.
    const events = seedHistory(realNow(), Object.keys(byName));
    const totals = {};
    for (const e of events) totals[e.product] = (totals[e.product] || 0) + (e.action === 'purchase' ? e.qty : -e.qty);
    this.tx(() => {
      for (const p of Object.values(byName)) {
        const opening = Math.max(0, p.target - (totals[p.name] || 0));
        this._setQty(p, opening);
        this._insertTx({ batchId: this._newBatch({ raw_text: 'Opening stock', source: 'manual' }), product: p, action: 'recount', qtyDelta: opening, before: 0, after: opening });
      }
      for (const e of events) {
        this.now = () => e.at;
        const p = this.getProduct(byName[e.product].id);
        const delta = e.action === 'purchase' ? e.qty : -e.qty;
        const price = e.action === 'purchase' ? p.cost_price : p.sell_price;
        const b = this._newBatch({ raw_text: e.text, source: 'voice' });
        this._setQty(p, p.quantity + delta);
        this._insertTx({ batchId: b, product: p, action: e.action, qtyDelta: delta, before: p.quantity, after: round(p.quantity + delta, 4), unitPrice: price, amount: price != null ? price * e.qty : null });
      }
    });
    this.now = realNow;
    this._index = null;
  }
}
