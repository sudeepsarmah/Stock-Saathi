// Run: npm test   (node:test, no extra dependencies)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, matchProduct, buildIndex, parseBest, interpretAnswer } from './nlp.js';
import { Store } from './store.js';
import { Providers, interpret, answerDraft, editDraft, commitDraft, isPlaceholder } from './assistant.js';
import { createApp } from './server.js';
import { SEED_PRODUCTS } from './seed.js';

const quiet = { warn() {}, error() {} };
const catalog = SEED_PRODUCTS.map((p, i) => ({ id: i + 1, name: p.name, local_names: p.local, aliases: p.aliases, unit: p.unit }));
const index = buildIndex(catalog);
const one = (text) => parseCommand(text)[0];
const fresh = () => new Store({ seed: true });
const providers = () => new Providers({}, { log: quiet });
const say = (store, text, lang = 'en') => interpret({ transcript: text, lang, store, providers: providers() });

describe('parser — requirement example commands', () => {
  test('"Aaj 20 packet Maggi stock mein add karo." → stock in, 20 packet Maggi', () => {
    const a = one('Aaj 20 packet Maggi stock mein add karo.');
    assert.equal(a.action, 'purchase'); // "karo" must not turn this into a recount
    assert.equal(a.quantity, 20);
    assert.equal(a.unit_heard, 'packet');
    assert.equal(a.product_heard, 'maggi');
  });
  test('"5 biscuit packet aur 2 tel ke dabbe bech diye." → two sales, verb shared', () => {
    const [a, b] = parseCommand('5 biscuit packet aur 2 tel ke dabbe bech diye.');
    assert.deepEqual([a.action, a.quantity, a.unit_heard, a.product_heard], ['sale', 5, 'packet', 'biscuit']);
    assert.deepEqual([b.action, b.quantity, b.unit_heard, b.product_heard], ['sale', 2, 'box', 'tel']);
  });
  test('"Kitna Amul butter bacha hai?" → stock query, nothing changes', () => {
    const a = one('Kitna Amul butter bacha hai?');
    assert.equal(a.intent, 'query_stock');
    assert.equal(a.product_heard, 'amul butter');
  });
  test('"Kaunsa stock pichhle mahine se nahi bik raha?" → slow-moving, 30 days (negation is not a sale)', () => {
    const a = one('Kaunsa stock pichhle mahine se nahi bik raha?');
    assert.equal(a.intent, 'slow_moving');
    assert.equal(a.period_days, 30);
  });
  test('"10 packet Parle-G add karo." → the G is not grams', () => {
    const a = one('10 packet Parle-G add karo.');
    assert.deepEqual([a.action, a.quantity, a.unit_heard, a.product_heard], ['purchase', 10, 'packet', 'parle g']);
  });
});

describe('parser — mixed languages and scripts', () => {
  for (const [text, action, qty, product] of [
    ['ரெண்டு Maggi vitten', 'sale', 2, 'maggi'],
    ['दो पैकेट मैगी बेचा', 'sale', 2, 'मैगी'],
    ['பத்து கிலோ அரிசி வந்தது', 'purchase', 10, 'அரிசி'],
    ['sold 3 packets of Parle-G', 'sale', 3, 'parle g'],
    ['received 12 eggs', 'purchase', 12, 'eggs'],
    ['ek dozen ande beche', 'sale', 1, 'ande'],
    ['aadha kilo cheeni becha', 'sale', 0.5, 'cheeni'],
    ['3 ande toot gaye', 'damaged', 3, 'ande'],
  ]) {
    test(text, () => {
      const a = one(text);
      assert.equal(a.action, action);
      assert.equal(a.quantity, qty);
      assert.equal(a.product_heard, product);
    });
  }
  test('price per unit vs total', () => {
    assert.deepEqual([one('10 kilo cheeni aayi 40 rupaye kilo').price, one('10 kilo cheeni aayi 40 rupaye kilo').price_kind], [40, 'per_unit']);
    assert.deepEqual([one('1 kilo chini 45 rupaye mein becha').price, one('1 kilo chini 45 rupaye mein becha').price_kind], [45, 'total']);
    const p = one('Maggi ka rate 15 kar do');
    assert.deepEqual([p.action, p.price, p.quantity], ['set_price', 15, null]);
  });
  test('"Maggi nahi bika" never becomes a sale', () => assert.notEqual(one('Maggi nahi bika').action, 'sale'));
  test('"Bread khatam ho gaya" → recount to 0', () => assert.deepEqual([one('Bread khatam ho gaya').action, one('Bread khatam ho gaya').quantity], ['recount', 0]));
});

describe('matcher — never guess silently', () => {
  test('exact alias in any script', () => {
    for (const h of ['maggi', 'मैगी', 'மேகி', 'cheeni', 'சர்க்கரை', 'parle g', 'biscuit', 'tel']) assert.equal(matchProduct(h, index).status, 'exact', h);
  });
  test('"amul butter" must NOT be auto-matched to Amul Milk', () => assert.ok(['ambiguous', 'none'].includes(matchProduct('amul butter', index).status)));
  test('"amul doodh" still finds Amul Milk', () => assert.equal(matchProduct('amul doodh', index).product?.name ?? matchProduct('amul doodh', index).candidates[0]?.name, 'Amul Milk'));
  test('"tata" is ambiguous (Salt vs Tea)', () => {
    const m = matchProduct('tata', index);
    assert.equal(m.status, 'ambiguous');
    assert.ok(m.candidates.some((c) => c.name === 'Tata Salt') && m.candidates.some((c) => c.name === 'Tata Tea'));
  });
  test('accent / suffix variants are inferred, not exact', () => {
    assert.equal(matchProduct('makki', index).status, 'inferred');
    assert.equal(matchProduct('maggiyai', index).product?.name, 'Maggi Noodles');
  });
  test('n-best: picks the alternative that matches the catalogue', () => {
    const best = parseBest([{ text: 'do packet magic becha' }, { text: 'do packet maggi becha' }], index);
    assert.equal(best.text, 'do packet maggi becha');
  });
});

describe('drafts — provenance and clarification', () => {
  test('"Maggi becha" asks for quantity; never assumes 1', async () => {
    const r = await say(fresh(), 'Maggi becha');
    assert.equal(r.draft.status, 'needs_input');
    assert.equal(r.draft.question.field, 'quantity');
    assert.equal(r.draft.lines[0].quantity, null);
  });
  test('"5 Maggi" does not preselect Sold', async () => {
    const r = await say(fresh(), '5 Maggi');
    assert.equal(r.draft.lines[0].action, null);
    assert.equal(r.draft.question.field, 'action');
  });
  test('"2 tel ke dabbe" asks for pack size, then converts and remembers', async () => {
    const store = fresh();
    const r = await say(store, '2 tel ke dabbe bech diye');
    assert.equal(r.draft.question.field, 'pack_size');
    const d = answerDraft({ draft: r.draft, answer: { text: '1 litre' }, store });
    assert.equal(d.status, 'ready');
    assert.equal(d.lines[0].quantity, 2);
    assert.equal(d.lines[0].quantity_source, 'inferred');
    commitDraft({ draft: d, client_request_id: 'pack-1', store });
    const oil = store.listProducts({ q: 'Fortune Oil' })[0];
    assert.equal(oil.pack_sizes.box, 1);
  });
  test('"Tata becha 2" → asks which; "tea wala" answers it; context kept', async () => {
    const store = fresh();
    const r = await say(store, 'Tata becha 2');
    assert.equal(r.draft.question.field, 'product');
    const d = answerDraft({ draft: r.draft, answer: { text: 'tea wala' }, store });
    assert.equal(d.lines[0].product.name, 'Tata Tea');
    assert.equal(d.lines[0].quantity, 2);
    assert.equal(d.status, 'ready');
  });
  test('additions mid-clarification: "aur ek Colgate bhi"', async () => {
    const store = fresh();
    const r = await say(store, 'Maggi becha');
    const d = answerDraft({ draft: r.draft, answer: { text: 'aur ek Colgate bhi' }, store });
    assert.equal(d.lines.length, 2);
    assert.equal(d.lines[1].product.name, 'Colgate');
  });
  test('cancel words drop the draft', async () => {
    const store = fresh();
    const r = await say(store, 'Maggi becha');
    assert.equal(answerDraft({ draft: r.draft, answer: { text: 'rehne do' }, store }).status, 'cancelled');
  });
  test('unknown product: offered, created only after confirmation, alias learned', async () => {
    const store = fresh();
    const r = await say(store, '5 packet Good Day aaye');
    assert.equal(r.draft.question.field, 'product');
    assert.ok(r.draft.question.options.some((o) => o.value === 'new'));
    assert.equal(store.listProducts({ q: 'Good Day' }).filter((p) => p.name === 'Good Day').length, 0);
    const d = answerDraft({ draft: r.draft, answer: { value: 'new', field: 'product', line_key: r.draft.lines[0].key }, store });
    assert.equal(d.status, 'ready');
    const c = commitDraft({ draft: d, client_request_id: 'gd-1', store });
    assert.ok(c.transactions.some((t) => t.action === 'create'));
    assert.equal(store.allProducts().find((p) => p.name === 'Good Day').quantity, 5);
  });
  test('queries answer immediately without a draft', async () => {
    const r = await say(fresh(), 'Atta kitna hai?');
    assert.equal(r.draft, null);
    assert.match(r.reply, /Atta: 30 kg left/);
  });
  test('"Kitna Amul butter bacha hai?" says it is not in the list', async () => {
    const r = await say(fresh(), 'Kitna Amul butter bacha hai?');
    assert.equal(r.answers[0].type, 'not_found');
    assert.equal(r.answers[0].offer_add, 'Amul Butter');
  });
});

describe('store — atomic, idempotent, undoable', () => {
  test('commit reports from stored rows; retry does not double count', async () => {
    const store = fresh();
    const r = await say(store, 'Aaj 20 packet Maggi stock mein add karo.');
    const c1 = commitDraft({ draft: r.draft, client_request_id: 'x1', store });
    assert.ok(c1.batch.id);
    assert.match(c1.reply.text, /Total 44/);
    const c2 = commitDraft({ draft: r.draft, client_request_id: 'x1', store });
    assert.equal(c2.duplicate, true);
    assert.equal(store.listProducts({ q: 'Maggi' })[0].quantity, 44);
  });
  test('incomplete draft cannot be saved', async () => {
    const store = fresh();
    const r = await say(store, 'Maggi becha');
    assert.throws(() => commitDraft({ draft: r.draft, client_request_id: 'x2', store }), /How many/);
  });
  test('a failing line rolls back the whole batch', () => {
    const store = fresh();
    const before = store.listProducts({ q: 'Maggi' })[0].quantity;
    assert.throws(() =>
      store.commit({ client_request_id: 'x3', lines: [{ action: 'sale', product_id: 1, quantity: 2 }, { action: 'sale', product_id: 99999, quantity: 1 }] }),
    );
    assert.equal(store.listProducts({ q: 'Maggi' })[0].quantity, before);
    assert.equal(store.findBatchByRequest('x3'), null);
  });
  test('undo restores stock and keeps the ledger', () => {
    const store = fresh();
    const r = store.commit({ client_request_id: 'x4', lines: [{ action: 'sale', product_id: 1, quantity: 3 }] });
    const after = store.getProduct(1).quantity;
    store.undo(r.batch.id);
    assert.equal(store.getProduct(1).quantity, after + 3);
    assert.throws(() => store.undo(r.batch.id), /already undone/);
    assert.ok(store.transactions({ product_id: 1 }).some((t) => t.batch_id === r.batch.id && t.undone_at));
  });
  test('damaged stock is not revenue', () => {
    const store = fresh();
    const before = store.salesSummary(1).sales;
    store.commit({ client_request_id: 'x5', lines: [{ action: 'damaged', product_id: 13, quantity: 3 }] });
    assert.equal(store.salesSummary(1).sales, before);
  });
});

describe('reports — no "unsold" claims on incomplete records', () => {
  test('seeded shop: Surf Excel and Colgate have no recorded sales, Tata Tea is slow', () => {
    const r = fresh().slowMoving(30);
    assert.equal(r.status, 'ok');
    assert.deepEqual(r.no_sales.map((x) => x.name).sort(), ['Colgate', 'Surf Excel']);
    assert.ok(r.slow.some((x) => x.name === 'Tata Tea'));
  });
  test('thin records → insufficient, no item list', () => {
    const store = new Store({ seed: false });
    store.commit({ client_request_id: 'y1', lines: [{ action: 'recount', new_product: { name: 'Soap', unit: 'piece' }, quantity: 10 }] });
    const r = store.slowMoving(30);
    assert.equal(r.status, 'insufficient_records');
    assert.equal(r.no_sales.length, 0);
  });
  test('a downward recount means "can\'t tell", not "no sales"', () => {
    const store = fresh();
    store.commit({ client_request_id: 'y2', lines: [{ action: 'recount', product_id: store.listProducts({ q: 'Surf Excel' })[0].id, quantity: 4 }] });
    const r = store.slowMoving(30);
    assert.ok(r.cant_tell.some((x) => x.name === 'Surf Excel'));
    assert.ok(!r.no_sales.some((x) => x.name === 'Surf Excel'));
  });
});

describe('resilience — no keys needed, failures never crash', () => {
  test('placeholder values count as unset', () => {
    assert.ok(isPlaceholder('your-nlu-api-key-here') && isPlaceholder('') && !isPlaceholder('sk-real'));
    const p = new Providers({ NLU_PROVIDER: 'llm', NLU_API_KEY: 'your-nlu-api-key-here' }, { log: quiet });
    assert.equal(p.health().nlu.active, 'rules');
    assert.equal(p.health().nlu.state, 'unavailable');
  });
  test('a configured-but-failing provider falls back to the offline parser', async () => {
    const p = new Providers({ NLU_PROVIDER: 'llm', NLU_API_KEY: 'k', NLU_MODEL: 'm' }, { log: quiet });
    const r = await interpret({ transcript: '2 Maggi becha', lang: 'en', store: fresh(), providers: p });
    assert.equal(r.engine, 'rules');
    assert.equal(r.degraded, true);
    assert.equal(r.draft.lines[0].quantity, 2);
    assert.equal(p.health().nlu.state, 'degraded');
  });
  test('HTTP API works end to end with an empty environment', async () => {
    const app = createApp({ store: fresh(), providers: new Providers({}, { log: quiet }), env: {} });
    const server = app.listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (u, b) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    try {
      const h = await (await fetch(`${base}/api/health`)).json();
      assert.equal(h.ok, true);
      const cmd = await (await post('/api/commands', { transcript: '2 Maggi becha', lang: 'hi' })).json();
      assert.equal(cmd.draft.status, 'ready');
      const res = await post('/api/drafts/commit', { draft: cmd.draft, client_request_id: 'http-1' });
      assert.equal(res.status, 201);
      const saved = await res.json();
      assert.match(saved.reply.text, /हो गया/);
      const check = await (await fetch(`${base}/api/requests/http-1`)).json();
      assert.equal(check.saved, true);
      const stt = await post('/api/stt/transcribe', {});
      assert.equal(stt.status, 503);
      assert.equal((await stt.json()).error.code, 'stt_unavailable');
      const bad = await fetch(`${base}/api/commands`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
      assert.equal(bad.status, 400);
      assert.equal((await fetch(`${base}/store.js`)).status, 404); // server code is never served
    } finally {
      server.close();
    }
  });
});
