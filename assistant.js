// Assistant layer: pluggable NLU/STT providers, the resolver that turns
// candidate actions into drafts with field provenance, clarification
// questions, answer handling and multilingual replies.
//
// Core rule: providers only PROPOSE. The resolver decides what was actually
// said (exact catalogue match, number present in the transcript) and marks
// everything else as inferred or missing. Nothing is guessed silently.
import crypto from 'node:crypto';
import { parseBest, parseCommand, matchProduct, searchProducts, convert, canonicalUnit, unitLabel, interpretAnswer, isMutation, ACTIONS_IN } from './nlp.js';
import { titleCase, round } from './text.js';
import { HttpError, stockState } from './store.js';

// ═══════════════════════════ Providers ═══════════════════════════
export const isPlaceholder = (v) => !v || !String(v).trim() || /^your[-_].*[-_]here$/i.test(String(v).trim()) || /^(changeme|xxx+|todo)$/i.test(String(v).trim());

/** Built-in offline parser — always available, no credentials. */
const rulesProvider = {
  name: 'rules',
  isConfigured: () => true,
  async interpret({ alternatives, index }) {
    const best = parseBest(alternatives, index);
    return { transcript: best.text, actions: best.actions };
  },
};

/**
 * Placeholder slot for an external LLM (provider not chosen yet).
 * To integrate: implement interpret() to call the API with the transcript,
 * alternatives, catalogue (and draft when answering) and return
 * { transcript, actions: CandidateAction[] } — see README "Future API integration".
 */
const llmPlaceholder = {
  name: 'llm',
  isConfigured: (env) => !isPlaceholder(env.NLU_API_KEY) && !isPlaceholder(env.NLU_MODEL),
  async interpret() {
    throw Object.assign(new Error('LLM provider is not integrated yet'), { code: 'not_implemented' });
  },
};

const NLU_PROVIDERS = { rules: rulesProvider, llm: llmPlaceholder };

/** Server-side speech-to-text slots. "browser" means recognition happens on the phone. */
const STT_PROVIDERS = {
  browser: { name: 'browser', serverSide: false, isConfigured: () => true },
  google: { name: 'google', serverSide: true, isConfigured: (env) => !isPlaceholder(env.STT_API_KEY) },
  whisper: { name: 'whisper', serverSide: true, isConfigured: (env) => !isPlaceholder(env.STT_API_KEY) },
  sarvam: { name: 'sarvam', serverSide: true, isConfigured: (env) => !isPlaceholder(env.STT_API_KEY) },
};

export class Providers {
  constructor(env = process.env, { log = console } = {}) {
    this.env = env;
    this.log = log;
    this.timeoutMs = (Number(env.NLU_TIMEOUT_SECONDS) || 10) * 1000;
    this.nluSelected = (env.NLU_PROVIDER || 'rules').toLowerCase();
    this.sttSelected = (env.STT_PROVIDER || 'browser').toLowerCase();
    this.cooldownUntil = 0;
    this.lastError = null;
    const nlu = NLU_PROVIDERS[this.nluSelected];
    if (!nlu) log.warn(`[nlu] Unknown NLU_PROVIDER "${this.nluSelected}" — using offline parser.`);
    else if (!nlu.isConfigured(env)) log.warn(`[nlu] NLU provider "${this.nluSelected}" selected but not configured — using offline parser.`);
    const stt = STT_PROVIDERS[this.sttSelected];
    if (!stt) log.warn(`[stt] Unknown STT_PROVIDER "${this.sttSelected}" — using browser speech recognition.`);
    else if (!stt.isConfigured(env)) log.warn(`[stt] STT provider "${this.sttSelected}" selected but not configured — using browser speech recognition.`);
  }

  get external() {
    const p = NLU_PROVIDERS[this.nluSelected];
    return p && p !== rulesProvider && p.isConfigured(this.env) ? p : null;
  }

  async interpret(input) {
    const ext = this.external;
    if (ext && Date.now() >= this.cooldownUntil) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      try {
        const out = await Promise.race([
          ext.interpret({ ...input, signal: ctrl.signal }),
          new Promise((_, rej) => ctrl.signal.addEventListener('abort', () => rej(Object.assign(new Error('timeout'), { code: 'timeout' })))),
        ]);
        if (!out || !Array.isArray(out.actions) || !out.actions.length) throw Object.assign(new Error('invalid provider output'), { code: 'invalid_output' });
        this.lastError = null;
        return { ...out, transcript: out.transcript || input.alternatives[0]?.text || '', engine: ext.name };
      } catch (e) {
        this.lastError = { code: e.code || 'error', message: e.message, at: new Date().toISOString() };
        this.cooldownUntil = Date.now() + 60_000;
        this.log.warn(`[nlu] ${ext.name} unavailable (${this.lastError.code}) — falling back to offline parser.`);
      } finally {
        clearTimeout(timer);
      }
    }
    const out = await rulesProvider.interpret(input);
    return { ...out, engine: 'rules', degraded: Boolean(ext) };
  }

  stt() {
    const p = STT_PROVIDERS[this.sttSelected];
    return p && p.isConfigured(this.env) ? p : STT_PROVIDERS.browser;
  }

  health() {
    const ext = this.external;
    const nluState = this.nluSelected === 'rules' ? 'ok' : !ext ? 'unavailable' : this.lastError ? 'degraded' : 'ok';
    const stt = this.stt();
    return {
      nlu: { selected: this.nluSelected, active: ext && !this.lastError ? ext.name : 'rules', configured: this.nluSelected === 'rules' || Boolean(ext), state: nluState, last_error: this.lastError },
      stt: { selected: this.sttSelected, active: stt.name, server_side: stt.serverSide, configured: stt.name === this.sttSelected, state: stt.name === this.sttSelected ? 'ok' : 'unavailable' },
    };
  }
}

// ═══════════════════════════ Formatting & messages ═══════════════════════════
export const LANGS = ['en', 'hi', 'ta'];
export const pickLang = (l) => (LANGS.includes(l) ? l : 'en');
const fmtQty = (n) => (n == null ? '?' : String(round(n, 3)));
const fmtINR = (n) => (n == null ? '' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const pname = (p, lang) => (p ? (lang !== 'en' && p.local_names?.[lang]) || p.name : '');

const M = {
  en: {
    saved: 'Saved.', sold: '{n}: {q} {u} sold{amt}. {after} {u} left.', purchase: '{n}: {q} {u} added{amt}. Total {after} {u}.',
    customer_return: '{n}: {q} {u} returned by customer. Total {after} {u}.', free_in: '{n}: {q} {u} free stock added. Total {after} {u}.',
    removed: '{n}: {q} {u} removed ({r}). {after} {u} left.', recount: '{n}: stock set to {after} {u}.', set_price: '{n}: {pt} price set to {p}.',
    create: 'New product added: {n}.', low: '{n} is running low ({after} {u} left).', out: '{n} is now out of stock.', negative: '{n} stock is below zero — please recount.',
    reasons: { damaged: 'damaged', expired: 'expired', supplier_return: 'returned to supplier', own_use: 'own use' }, sell: 'selling', cost: 'cost',
    stock_left: '{n}: {q} {u} left.', stock_low_suffix: ' Stock is low.', stock_out: '{n} is out of stock.', stock_neg: '{n} shows {q} {u} — please recount.',
    heard_as: '(heard "{h}") ', not_in_list: '"{h}" isn\'t in your stock list yet.', which: 'Which one did you mean?',
    search_none: 'No products found for "{h}".', search_some: '{c} products found: {list}.', search_all: '{c} products in your list.',
    low_none: 'All items have enough stock.', low_some: '{c} items need reordering: {list}.',
    summary_today: "Today's recorded sales: {s} from {e} entries.", summary_days: 'Recorded sales in the last {d} days: {s} from {e} entries.',
    unpriced: ' {x} sales had no price.', coverage: ' Records cover {a} of {d} days.',
    slow_insufficient: 'Records cover only {a} of the last {d} days — not enough to tell what isn\'t selling.',
    slow_result: 'Based on records for {a} of {d} days: ', slow_none: 'every item with stock had recorded sales.', slow_nosale: 'no recorded sales for {list}', slow_slow: 'slow-moving: {list}',
    overview: '{t} products, stock value {v} at cost. {l} low, {o} out of stock. Today\'s recorded sales {s}.',
    cancelled: 'Cancelled. Nothing was saved.', negated: 'Nothing recorded — that sounded like "not sold". Say it again if something changed.',
    unknown: 'Sorry, I didn\'t understand. Try: "2 Maggi becha", "10 kilo cheeni aayi" or "Atta kitna hai?"',
    q_which: 'Which "{h}"?', q_product: 'Which product?', q_new: '"{h}" isn\'t in your list. Add it as a new product?', q_action: 'What happened to {n}?',
    q_qty: 'How many {u} of {n}?', q_pack: 'How many {u} in 1 {pu} of {n}?', q_unit: 'How is {n} counted?',
    o_new: 'Add "{h}" as new', o_skip: 'Skip this line', confirm_ready: 'Please check and confirm.',
    actions: { sale: 'Sold', purchase: 'Received', customer_return: 'Customer return', free_in: 'Free / scheme', damaged: 'Damaged', expired: 'Expired', supplier_return: 'Returned to supplier', own_use: 'Own use', recount: 'Recount', set_price: 'Set price' },
  },
  hi: {
    saved: 'हो गया।', sold: '{n}: {q} {u} बिक्री दर्ज{amt}। बाकी {after} {u}।', purchase: '{n}: {q} {u} स्टॉक जोड़ा गया{amt}। कुल {after} {u}।',
    customer_return: '{n}: ग्राहक ने {q} {u} वापस किया। कुल {after} {u}।', free_in: '{n}: {q} {u} फ्री स्टॉक जोड़ा गया। कुल {after} {u}।',
    removed: '{n}: {q} {u} कम किया गया ({r})। बाकी {after} {u}।', recount: '{n}: स्टॉक {after} {u} सेट किया गया।', set_price: '{n}: {pt} रेट {p} सेट।',
    create: 'नया आइटम जोड़ा गया: {n}।', low: '{n} कम है, {after} {u} बचे हैं।', out: '{n} ख़त्म हो गया।', negative: '{n} का स्टॉक शून्य से कम है — गिनती कर लें।',
    reasons: { damaged: 'ख़राब', expired: 'एक्सपायर', supplier_return: 'सप्लायर को वापस', own_use: 'घर के लिए' }, sell: 'बिक्री', cost: 'खरीद',
    stock_left: '{n}: {q} {u} बाकी है।', stock_low_suffix: ' स्टॉक कम है।', stock_out: '{n} ख़त्म है।', stock_neg: '{n}: {q} {u} दिख रहा है — गिनती कर लें।',
    heard_as: '("{h}" सुना) ', not_in_list: '"{h}" अभी आपकी लिस्ट में नहीं है।', which: 'आपका मतलब कौनसा था?',
    search_none: '"{h}" के लिए कोई आइटम नहीं मिला।', search_some: '{c} आइटम मिले: {list}।', search_all: 'लिस्ट में {c} आइटम हैं।',
    low_none: 'सब चीज़ों का स्टॉक ठीक है।', low_some: '{c} चीज़ें मंगानी हैं: {list}।',
    summary_today: 'आज की दर्ज बिक्री {s}, {e} एंट्री।', summary_days: 'पिछले {d} दिन की दर्ज बिक्री {s}, {e} एंट्री।',
    unpriced: ' {x} बिक्री में रेट नहीं था।', coverage: ' {d} में से {a} दिन के रिकॉर्ड हैं।',
    slow_insufficient: 'पिछले {d} दिन में सिर्फ़ {a} दिन के रिकॉर्ड हैं — यह बताने के लिए काफ़ी नहीं।',
    slow_result: '{d} में से {a} दिन के रिकॉर्ड के हिसाब से: ', slow_none: 'हर आइटम की बिक्री दर्ज है।', slow_nosale: '{list} की कोई बिक्री दर्ज नहीं', slow_slow: 'धीरे बिक रहा: {list}',
    overview: '{t} आइटम, स्टॉक की कीमत {v}। {l} कम, {o} ख़त्म। आज की दर्ज बिक्री {s}।',
    cancelled: 'रद्द किया। कुछ सेव नहीं हुआ।', negated: 'कुछ दर्ज नहीं किया — यह "नहीं बिका" जैसा लगा।',
    unknown: 'माफ़ कीजिए, समझ नहीं आया। ऐसे बोलें: "2 मैगी बेचा", "10 किलो चीनी आई" या "आटा कितना है?"',
    q_which: 'कौनसा "{h}"?', q_product: 'कौनसा आइटम?', q_new: '"{h}" लिस्ट में नहीं है। नया आइटम बनाएं?', q_action: '{n} का क्या हुआ?',
    q_qty: '{n} कितने {u}?', q_pack: '{n} के 1 {pu} में कितने {u}?', q_unit: '{n} किस यूनिट में गिनें?',
    o_new: '"{h}" नया जोड़ें', o_skip: 'यह लाइन छोड़ें', confirm_ready: 'जाँच कर कन्फ़र्म करें।',
    actions: { sale: 'बेचा', purchase: 'आया', customer_return: 'ग्राहक वापसी', free_in: 'फ्री / स्कीम', damaged: 'ख़राब', expired: 'एक्सपायर', supplier_return: 'सप्लायर को वापस', own_use: 'घर के लिए', recount: 'गिनती', set_price: 'रेट' },
  },
  ta: {
    saved: 'சேமிக்கப்பட்டது.', sold: '{n}: {q} {u} விற்பனை பதிவு{amt}. மீதம் {after} {u}.', purchase: '{n}: {q} {u} சேர்க்கப்பட்டது{amt}. மொத்தம் {after} {u}.',
    customer_return: '{n}: வாடிக்கையாளர் {q} {u} திருப்பினார். மொத்தம் {after} {u}.', free_in: '{n}: {q} {u} இலவச ஸ்டாக் சேர்க்கப்பட்டது. மொத்தம் {after} {u}.',
    removed: '{n}: {q} {u} குறைக்கப்பட்டது ({r}). மீதம் {after} {u}.', recount: '{n}: ஸ்டாக் {after} {u} ஆக அமைக்கப்பட்டது.', set_price: '{n}: {pt} விலை {p}.',
    create: 'புதிய பொருள் சேர்க்கப்பட்டது: {n}.', low: '{n} குறைவாக உள்ளது, {after} {u} மீதம்.', out: '{n} தீர்ந்துவிட்டது.', negative: '{n} ஸ்டாக் பூஜ்யத்துக்கு கீழ் — எண்ணிப் பாருங்கள்.',
    reasons: { damaged: 'சேதம்', expired: 'காலாவதி', supplier_return: 'சப்ளையருக்கு திருப்பி', own_use: 'சொந்த உபயோகம்' }, sell: 'விற்பனை', cost: 'வாங்கும்',
    stock_left: '{n}: {q} {u} மீதம் உள்ளது.', stock_low_suffix: ' ஸ்டாக் குறைவு.', stock_out: '{n} தீர்ந்துவிட்டது.', stock_neg: '{n}: {q} {u} — எண்ணிப் பாருங்கள்.',
    heard_as: '("{h}" கேட்டது) ', not_in_list: '"{h}" உங்கள் பட்டியலில் இல்லை.', which: 'எதைச் சொன்னீர்கள்?',
    search_none: '"{h}" க்கு பொருள் இல்லை.', search_some: '{c} பொருட்கள்: {list}.', search_all: 'பட்டியலில் {c} பொருட்கள்.',
    low_none: 'எல்லா பொருட்களும் போதுமான அளவு உள்ளன.', low_some: '{c} பொருட்கள் வாங்க வேண்டும்: {list}.',
    summary_today: 'இன்றைய பதிவு விற்பனை {s}, {e} பதிவுகள்.', summary_days: 'கடந்த {d} நாள் பதிவு விற்பனை {s}, {e} பதிவுகள்.',
    unpriced: ' {x} விற்பனைக்கு விலை இல்லை.', coverage: ' {d} நாளில் {a} நாள் பதிவுகள் உள்ளன.',
    slow_insufficient: 'கடந்த {d} நாளில் {a} நாள் பதிவுகள் மட்டுமே — சொல்ல போதாது.',
    slow_result: '{d} நாளில் {a} நாள் பதிவுகளின்படி: ', slow_none: 'எல்லா பொருட்களுக்கும் விற்பனை பதிவு உள்ளது.', slow_nosale: '{list} விற்பனை பதிவு இல்லை', slow_slow: 'மெதுவாக விற்கும்: {list}',
    overview: '{t} பொருட்கள், ஸ்டாக் மதிப்பு {v}. {l} குறைவு, {o} தீர்ந்தது. இன்றைய பதிவு விற்பனை {s}.',
    cancelled: 'ரத்து செய்யப்பட்டது. எதுவும் சேமிக்கவில்லை.', negated: 'எதுவும் பதிவு செய்யவில்லை — "விற்கவில்லை" போல் கேட்டது.',
    unknown: 'மன்னிக்கவும், புரியவில்லை. இப்படி சொல்லுங்கள்: "ரெண்டு Maggi vitten", "10 கிலோ சர்க்கரை வந்தது", "அரிசி எவ்வளவு இருக்கு?"',
    q_which: 'எந்த "{h}"?', q_product: 'எந்த பொருள்?', q_new: '"{h}" பட்டியலில் இல்லை. புதிதாக சேர்க்கவா?', q_action: '{n} என்ன ஆனது?',
    q_qty: '{n} எத்தனை {u}?', q_pack: '{n} 1 {pu}-ல் எத்தனை {u}?', q_unit: '{n} எந்த அளவில் எண்ணுவது?',
    o_new: '"{h}" புதிதாக சேர்', o_skip: 'இதை விடு', confirm_ready: 'சரிபார்த்து உறுதி செய்யுங்கள்.',
    actions: { sale: 'விற்றது', purchase: 'வந்தது', customer_return: 'வாடிக்கையாளர் திருப்பல்', free_in: 'இலவசம்', damaged: 'சேதம்', expired: 'காலாவதி', supplier_return: 'சப்ளையருக்கு திருப்பி', own_use: 'சொந்த உபயோகம்', recount: 'எண்ணிக்கை', set_price: 'விலை' },
  },
};

export function t(lang, key, vars = {}) {
  const s = M[pickLang(lang)][key] ?? M.en[key] ?? key;
  return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')) : s;
}
const listNames = (items, lang, n = 3) => items.slice(0, n).map((p) => pname(p, lang)).join(', ') + (items.length > n ? '…' : '');

// ═══════════════════════════ Read-only answers ═══════════════════════════
function answerQuery(a, store, lang) {
  const index = store.index();
  switch (a.intent) {
    case 'query_stock': {
      const m = matchProduct(a.product_heard, index);
      if (m.status === 'exact' || m.status === 'inferred') {
        const p = m.product;
        const vars = { n: pname(p, lang), q: fmtQty(p.quantity), u: unitLabel(p.unit, lang) };
        const st = stockState(p);
        let text = st === 'out' ? t(lang, 'stock_out', vars) : st === 'negative' ? t(lang, 'stock_neg', vars) : t(lang, 'stock_left', vars) + (st === 'low' ? t(lang, 'stock_low_suffix') : '');
        if (m.status === 'inferred') text = t(lang, 'heard_as', { h: a.product_heard }) + text;
        return { type: 'stock', text, products: [{ ...p, state: st }] };
      }
      const text = `${t(lang, 'not_in_list', { h: a.product_heard })}${m.candidates.length ? ' ' + t(lang, 'which') : ''}`;
      return { type: 'not_found', text, heard: a.product_heard, suggestions: m.candidates, offer_add: titleCase(a.product_heard || '') };
    }
    case 'search': {
      const items = a.query ? searchProducts(a.query, index) : store.allProducts();
      const text = !items.length ? t(lang, 'search_none', { h: a.query }) : a.query ? t(lang, 'search_some', { c: items.length, list: listNames(items, lang) }) : t(lang, 'search_all', { c: items.length });
      return { type: 'search', text, products: items.map((p) => ({ ...p, state: stockState(p) })), offer_add: !items.length && a.query ? titleCase(a.query) : null };
    }
    case 'low_stock': {
      const items = store.lowStock();
      return { type: 'low_stock', text: items.length ? t(lang, 'low_some', { c: items.length, list: listNames(items, lang) }) : t(lang, 'low_none'), products: items };
    }
    case 'sales_summary': {
      const d = Math.min(Math.max(Math.round(a.period_days || 1), 1), 365);
      const s = store.salesSummary(d);
      let text = t(lang, d <= 1 ? 'summary_today' : 'summary_days', { s: fmtINR(s.sales), e: s.entries, d });
      if (s.unpriced_entries) text += t(lang, 'unpriced', { x: s.unpriced_entries });
      if (s.coverage && s.coverage.ratio < 1) text += t(lang, 'coverage', { a: s.coverage.active_days, d });
      return { type: 'sales_summary', text, summary: s };
    }
    case 'slow_moving': {
      const d = Math.min(Math.max(Math.round(a.period_days || 30), 7), 365);
      const r = store.slowMoving(d);
      if (r.status === 'insufficient_records') return { type: 'slow_moving', text: t(lang, 'slow_insufficient', { a: r.coverage.active_days, d }), report: r };
      const parts = [];
      if (r.no_sales.length) parts.push(t(lang, 'slow_nosale', { list: listNames(r.no_sales, lang) }));
      if (r.slow.length) parts.push(t(lang, 'slow_slow', { list: listNames(r.slow, lang) }));
      const text = t(lang, 'slow_result', { a: r.coverage.active_days, d }) + (parts.length ? parts.join('; ') + '.' : t(lang, 'slow_none'));
      return { type: 'slow_moving', text, report: r };
    }
    case 'overview': {
      const o = store.overview();
      return { type: 'overview', text: t(lang, 'overview', { t: o.total_products, v: fmtINR(o.stock_value_cost), l: o.low, o: o.out + o.negative, s: fmtINR(o.today.sales) }), overview: o };
    }
    case 'cancel':
      return { type: 'info', text: t(lang, 'cancelled') };
    default:
      return { type: 'help', text: t(lang, a.reason === 'negated' ? 'negated' : 'unknown') };
  }
}

// ═══════════════════════════ Drafts ═══════════════════════════
const newKey = () => crypto.randomUUID().slice(0, 8);

function lineFromAction(a) {
  return {
    key: newKey(),
    action: a.action || null,
    action_source: a.action ? (a.action_inherited ? 'inferred' : 'said') : 'missing',
    action_options: a.action_options || null,
    product_heard: a.product_heard || null,
    product_id: null,
    product_choice: null, // 'user' when picked by the user
    suggested_id: a.product_id ?? null, // provider suggestion — verified, never trusted
    new_product: null,
    qty_heard: a.quantity ?? null,
    unit_heard: a.unit_heard || null,
    khatam: Boolean(a.khatam),
    quantity_user: null, // quantity typed in the product's unit
    pack_size: null,
    remember_pack: true,
    price_heard: a.price ?? null,
    price_kind: a.price_kind || null,
    price_type: a.price_type || (a.action === 'set_price' ? 'sell' : null),
    unit_price_user: null,
    amount_user: null,
    learn_alias: null,
  };
}

/** Recompute every derived field of a line from its inputs and the live catalogue. */
function computeLine(raw, store, lang) {
  const L = { ...raw, warnings: [], missing: [] };
  const index = store.index();

  // ── Product ──
  let product = null;
  if (L.product_id != null && L.product_choice === 'user') {
    product = store.getProduct(L.product_id);
    L.product_source = product ? 'user' : 'missing';
  } else if (L.new_product?.confirmed) {
    L.product_source = 'new';
  } else if (L.product_heard) {
    const m = matchProduct(L.product_heard, index);
    L.candidates = m.candidates;
    L.match_status = m.status;
    if (m.status === 'exact') {
      product = m.product;
      L.product_source = 'said';
    } else if (m.status === 'inferred') {
      product = m.product;
      L.product_source = 'inferred';
    } else {
      L.product_source = 'missing';
    }
  } else {
    L.product_source = 'missing';
  }
  if (product && product.archived) {
    product = null;
    L.product_source = 'missing';
  }
  L.product_id = product?.id ?? null;
  L.product = product ? { id: product.id, name: product.name, display: pname(product, lang), unit: product.unit, quantity: product.quantity, sell_price: product.sell_price, cost_price: product.cost_price, pack_sizes: product.pack_sizes } : null;
  if (L.product_source === 'missing') L.missing.push('product');

  // ── Action ──
  if (!L.action) L.missing.push('action');

  // ── Unit of the product (or of the new product) ──
  const unit = product?.unit || L.new_product?.unit || null;
  if (L.new_product?.confirmed && !L.new_product.unit) L.missing.push('unit');

  // ── Quantity (in the product's unit) ──
  L.conversion = null;
  L.needs_pack = null;
  L.quantity = null;
  if (L.action !== 'set_price') {
    if (L.quantity_user != null) {
      L.quantity = Number(L.quantity_user);
      L.quantity_source = 'user';
    } else if (L.khatam) {
      L.quantity = 0;
      L.quantity_source = 'said';
    } else if (L.qty_heard != null) {
      L.quantity_source = L.qty_source_override || 'said';
      if (unit) {
        const packs = { ...(product?.pack_sizes || {}), ...(L.pack_size ? { [L.unit_heard]: Number(L.pack_size) } : {}) };
        const c = convert(L.qty_heard, L.unit_heard, unit, packs);
        if (c) {
          L.quantity = c.qty;
          if (c.kind !== 'same') {
            L.conversion = { from_qty: L.qty_heard, from_unit: L.unit_heard, kind: c.kind };
            L.quantity_source = 'inferred';
          }
        } else {
          L.needs_pack = { unit: L.unit_heard, product_unit: unit };
          L.missing.push('pack_size');
        }
      }
      if (!L.unit_heard && unit) L.unit_source = 'inferred';
    } else {
      L.quantity_source = 'missing';
      L.missing.push('quantity');
    }
  }

  // ── Price ──
  L.unit_price = null;
  L.amount = null;
  L.price_source = null;
  const qty = L.quantity;
  if (L.action === 'set_price') {
    const p = L.unit_price_user ?? L.price_heard;
    L.unit_price = p != null ? Number(p) : null;
    L.price_source = L.unit_price_user != null ? 'user' : L.price_heard != null ? 'said' : 'missing';
    if (L.unit_price == null) L.missing.push('price');
  } else if (L.action && L.action !== 'recount' && L.action !== 'free_in' && qty) {
    if (L.amount_user != null) {
      L.amount = Number(L.amount_user);
      L.price_source = 'user';
    } else if (L.unit_price_user != null) {
      L.unit_price = Number(L.unit_price_user);
      L.price_source = 'user';
    } else if (L.price_heard != null) {
      if (L.price_kind === 'per_unit') L.unit_price = Number(L.price_heard);
      else L.amount = Number(L.price_heard);
      L.price_source = 'said';
    } else {
      const ref = ['sale', 'customer_return'].includes(L.action) ? product?.sell_price : product?.cost_price;
      if (ref != null) {
        L.unit_price = ref;
        L.price_source = 'inferred';
      } else if (L.action === 'sale') L.warnings.push('no_price');
    }
    if (L.amount == null && L.unit_price != null) L.amount = round(L.unit_price * qty, 2);
    if (L.unit_price == null && L.amount != null) L.unit_price = round(L.amount / qty, 2);
  }

  // ── Stock preview & warnings ──
  if (product && qty != null && L.action) {
    const before = product.quantity;
    const after = L.action === 'recount' ? qty : ACTIONS_IN.has(L.action) ? before + qty : L.action === 'set_price' ? before : before - qty;
    L.qty_before = before;
    L.qty_after = round(after, 4);
    if (after < 0) L.warnings.push('negative_stock');
  } else if (L.new_product?.confirmed && qty != null && L.action) {
    L.qty_before = 0;
    L.qty_after = ACTIONS_IN.has(L.action) || L.action === 'recount' ? qty : -qty;
    if (L.qty_after < 0) L.warnings.push('negative_stock');
  }
  if (L.action === 'recount' && qty === 0 && L.khatam) L.warnings = L.warnings.filter((w) => w !== 'negative_stock');
  L.complete = L.missing.length === 0;
  return L;
}

function questionFor(L, lang) {
  const h = L.product_heard || '';
  const n = L.product?.display || L.new_product?.name || titleCase(h);
  if (L.missing.includes('product')) {
    const cand = (L.candidates || []).map((c) => ({ value: c.id, label: c.name }));
    if (!h) return { line_key: L.key, field: 'product', text: t(lang, 'q_product'), options: [] };
    if (L.match_status === 'ambiguous') return { line_key: L.key, field: 'product', text: t(lang, 'q_which', { h }), options: [...cand, { value: 'new', label: t(lang, 'o_new', { h: titleCase(h) }) }] };
    return { line_key: L.key, field: 'product', text: t(lang, 'q_new', { h: titleCase(h) }), options: [{ value: 'new', label: t(lang, 'o_new', { h: titleCase(h) }) }, ...cand, { value: 'skip', label: t(lang, 'o_skip') }] };
  }
  if (L.missing.includes('action')) {
    const opts = L.action_options || ['sale', 'purchase', 'damaged', 'recount'];
    return { line_key: L.key, field: 'action', text: t(lang, 'q_action', { n }), options: opts.map((v) => ({ value: v, label: t(lang, 'actions')[v] })) };
  }
  if (L.missing.includes('unit')) {
    return { line_key: L.key, field: 'unit', text: t(lang, 'q_unit', { n }), options: ['packet', 'piece', 'kg', 'l', 'dozen', 'bottle', 'box'].map((v) => ({ value: v, label: unitLabel(v, lang) })) };
  }
  const u = unitLabel(L.product?.unit || L.new_product?.unit || L.unit_heard, lang);
  if (L.missing.includes('quantity')) return { line_key: L.key, field: 'quantity', text: t(lang, 'q_qty', { n, u }), options: [1, 2, 5, 10].map((v) => ({ value: v, label: String(v) })) };
  if (L.missing.includes('pack_size')) {
    return { line_key: L.key, field: 'pack_size', text: t(lang, 'q_pack', { n, u: unitLabel(L.needs_pack.product_unit, lang), pu: unitLabel(L.needs_pack.unit, lang) }), options: [1, 5, 10, 12, 24].map((v) => ({ value: v, label: `${v} ${unitLabel(L.needs_pack.product_unit, lang)}` })) };
  }
  return null;
}

export function refreshDraft(draft, store) {
  const lang = pickLang(draft.lang);
  const lines = draft.lines.map((l) => computeLine(l, store, lang));
  const d = { ...draft, lang, lines, version: (draft.version || 0) + 1 };
  if (d.cancelled) return { ...d, status: 'cancelled', question: null, reply: t(lang, 'cancelled') };
  const pending = lines.find((l) => !l.complete);
  d.question = pending && !d.stop_asking ? questionFor(pending, lang) : null;
  d.status = lines.length === 0 ? 'cancelled' : pending ? 'needs_input' : 'ready';
  d.reply = d.status === 'ready' ? t(lang, 'confirm_ready') : d.question?.text || '';
  return d;
}

const stripLine = (l) => {
  // Keep inputs only; derived fields are recomputed server-side every time.
  const keep = ['key', 'action', 'action_source', 'action_options', 'product_heard', 'product_id', 'product_choice', 'suggested_id', 'new_product', 'qty_heard', 'unit_heard', 'khatam', 'quantity_user', 'pack_size', 'remember_pack', 'price_heard', 'price_kind', 'price_type', 'unit_price_user', 'amount_user', 'learn_alias', 'qty_source_override'];
  return Object.fromEntries(keep.filter((k) => k in l).map((k) => [k, l[k]]));
};

function validateDraftShape(draft) {
  if (!draft || typeof draft !== 'object' || !Array.isArray(draft.lines) || draft.lines.length > 30) throw new HttpError(400, 'invalid_draft', 'Invalid draft.');
  return { ...draft, lines: draft.lines.map(stripLine) };
}

// ═══════════════════════════ Public API ═══════════════════════════
/** Interpret a spoken/typed command. Returns read-only answers and/or a draft. */
export async function interpret({ transcript, alternatives, lang, store, providers }) {
  lang = pickLang(lang);
  const alts = (Array.isArray(alternatives) && alternatives.length ? alternatives : [{ text: transcript, confidence: 1 }])
    .map((a) => (typeof a === 'string' ? { text: a } : a))
    .filter((a) => a && typeof a.text === 'string' && a.text.trim())
    .slice(0, 5)
    .map((a) => ({ text: a.text.slice(0, 500), confidence: Number(a.confidence) || null }));
  if (!alts.length) throw new HttpError(400, 'empty_command', 'Nothing was heard.');

  const index = store.index();
  const out = await providers.interpret({ transcript: alts[0].text, alternatives: alts, lang, index, catalog: store.allProducts() });
  const actions = out.actions.filter(Boolean);
  const answers = actions.filter((a) => a.intent !== 'change' || !isMutation(a.action ?? 'sale')).filter((a) => a.intent !== 'change').map((a) => answerQuery(a, store, lang));
  const changes = actions.filter((a) => a.intent === 'change');

  let draft = null;
  if (changes.length) {
    draft = refreshDraft({ id: crypto.randomUUID(), version: 0, lang, transcript: out.transcript, engine: out.engine, lines: changes.map(lineFromAction), attempts: 0, created_at: new Date().toISOString() }, store);
  }
  const reply = [...answers.map((a) => a.text), draft?.reply].filter(Boolean).join(' ');
  return { transcript: out.transcript, engine: out.engine, degraded: Boolean(out.degraded), answers, draft, reply };
}

/** Apply an answer — a tapped option {line_key, field, value} or free text {text} — to the pending question. */
export function answerDraft({ draft, answer, store }) {
  let d = refreshDraft(validateDraftShape(draft), store);
  const q = d.question;
  let value;
  let field = answer.field || q?.field;
  let key = answer.line_key || q?.line_key;

  if (answer.text != null) {
    const text = String(answer.text).slice(0, 300);
    const pendingLine = d.lines.find((l) => l.key === key);
    // More items rather than an answer? ("aur ek Colgate bhi" names a different product.)
    const extra = parseCommand(text).filter((a) => {
      if (a.intent !== 'change' && a.intent !== 'query_stock') return false;
      if (!a.product_heard) return false;
      const m = matchProduct(a.product_heard, store.index());
      return (m.status === 'exact' || m.status === 'inferred') && m.product.id !== pendingLine?.product_id && !(q?.options || []).some((o) => o.value === m.product.id);
    });
    const parsed = q && !extra.length ? interpretAnswer(text, q) : null;
    if (parsed?.cancel) return refreshDraft({ ...d, cancelled: true }, store);
    if (parsed) value = parsed.value;
    else {
      if (extra.length) {
        const fallbackAction = d.lines.find((l) => l.action)?.action || null;
        const lines = extra.map((a) => lineFromAction({ ...a, action: a.action || fallbackAction, action_inherited: !a.action && Boolean(fallbackAction) }));
        return refreshDraft({ ...d, lines: [...d.lines, ...lines] }, store);
      }
      const attempts = (d.attempts || 0) + 1;
      return refreshDraft({ ...d, attempts, stop_asking: attempts >= 3 }, store);
    }
  } else value = answer.value;

  const lines = d.lines.map((l) => {
    if (l.key !== key) return l;
    const n = { ...l };
    switch (field) {
      case 'product':
        if (value === 'skip') return null;
        if (value === 'new') {
          const u = l.unit_heard && !['box', 'carton', 'bag'].includes(l.unit_heard) ? l.unit_heard : null;
          n.new_product = { name: titleCase(l.product_heard || 'New item'), unit: u, heard: l.product_heard, confirmed: true };
          n.product_id = null;
          n.product_choice = null;
        } else {
          n.product_id = Number(value);
          n.product_choice = 'user';
          n.new_product = null;
          if (l.product_heard && l.match_status !== 'exact') n.learn_alias = l.product_heard;
        }
        break;
      case 'action':
        n.action = value;
        n.action_source = 'user';
        if (value === 'set_price') n.price_type = n.price_type || 'sell';
        break;
      case 'unit':
        n.new_product = { ...(l.new_product || {}), unit: value };
        break;
      case 'quantity':
        n.qty_heard = Number(value);
        n.qty_source_override = 'user';
        break;
      case 'pack_size':
        n.pack_size = Number(value);
        break;
      default:
        break;
    }
    return n;
  });
  return refreshDraft({ ...d, lines: lines.filter(Boolean), attempts: 0 }, store);
}

/** Direct edits from the confirmation card. */
export function editDraft({ draft, line_key, patch, store }) {
  const d = validateDraftShape(draft);
  const allowed = ['action', 'product_id', 'new_product', 'quantity', 'unit_price', 'amount', 'price_type', 'pack_size', 'remember_pack', 'remove'];
  const p = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)));
  const lines = d.lines
    .map((l) => {
      if (l.key !== line_key) return l;
      if (p.remove) return null;
      const n = { ...l };
      if ('action' in p) Object.assign(n, { action: p.action, action_source: 'user' });
      if ('product_id' in p) {
        Object.assign(n, { product_id: Number(p.product_id), product_choice: 'user', new_product: null });
        if (l.product_heard) n.learn_alias = l.product_heard;
      }
      if ('new_product' in p && p.new_product) Object.assign(n, { new_product: { ...p.new_product, heard: l.product_heard, confirmed: true }, product_id: null, product_choice: null });
      if ('quantity' in p) n.quantity_user = p.quantity === null || p.quantity === '' ? null : Number(p.quantity);
      if ('unit_price' in p) Object.assign(n, { unit_price_user: p.unit_price === '' ? null : p.unit_price, amount_user: null });
      if ('amount' in p) Object.assign(n, { amount_user: p.amount === '' ? null : p.amount, unit_price_user: null });
      if ('price_type' in p) n.price_type = p.price_type === 'cost' ? 'cost' : 'sell';
      if ('pack_size' in p) n.pack_size = Number(p.pack_size) || null;
      if ('remember_pack' in p) n.remember_pack = Boolean(p.remember_pack);
      return n;
    })
    .filter(Boolean);
  return refreshDraft({ ...d, lines }, store);
}

/** Save a complete draft. Success is reported only from what was read back from the DB. */
export function commitDraft({ draft, client_request_id, source = 'voice', store }) {
  // An identical retry returns the original result even if the catalogue changed since.
  const prior = client_request_id && store.findBatchByRequest(client_request_id);
  const lang = pickLang(draft?.lang);
  if (prior) return { ...prior, duplicate: true, reply: replyForBatch(prior, lang) };
  const d = refreshDraft(validateDraftShape(draft), store);
  if (d.status !== 'ready') throw new HttpError(422, 'draft_incomplete', d.question?.text || 'Some details are missing.', { draft: d });
  const lines = d.lines.map((l) => ({
    action: l.action,
    product_id: l.product_id,
    new_product: l.product_id ? null : l.new_product && { name: l.new_product.name, unit: l.new_product.unit, heard: l.new_product.heard, aliases: l.new_product.heard ? [l.new_product.heard] : [] },
    quantity: l.quantity,
    unit_price: l.unit_price,
    amount: l.amount,
    price_type: l.price_type,
    learn_alias: l.learn_alias,
    remember_pack: l.pack_size && l.remember_pack && l.needs_pack === null && l.conversion?.kind === 'pack' ? { unit: l.unit_heard, size: l.pack_size } : null,
    meta: { heard: l.product_heard, conversion: l.conversion, sources: { product: l.product_source, action: l.action_source, quantity: l.quantity_source, price: l.price_source } },
  }));
  const result = store.commit({ client_request_id, raw_text: d.transcript, source, lines });
  return { ...result, reply: replyForBatch(result, lang) };
}

/** Confirmation text built ONLY from the stored transactions and products. */
export function replyForBatch(result, lang) {
  lang = pickLang(lang);
  const byId = Object.fromEntries((result.products || []).map((p) => [p.id, p]));
  const parts = [t(lang, 'saved')];
  const alerts = [];
  for (const tx of result.transactions) {
    const p = byId[tx.product_id] || { name: tx.product_name, unit: '' };
    const vars = { n: pname(p, lang), q: fmtQty(Math.abs(tx.qty_delta)), u: unitLabel(p.unit, lang), after: fmtQty(tx.qty_after), amt: tx.amount != null && tx.action === 'sale' ? ` (${fmtINR(tx.amount)})` : tx.amount ? ` (${fmtINR(tx.amount)})` : '' };
    if (tx.action === 'create') parts.push(t(lang, 'create', vars));
    else if (tx.action === 'sale') parts.push(t(lang, 'sold', vars));
    else if (tx.action === 'purchase') parts.push(t(lang, 'purchase', vars));
    else if (tx.action === 'customer_return') parts.push(t(lang, 'customer_return', vars));
    else if (tx.action === 'free_in') parts.push(t(lang, 'free_in', vars));
    else if (tx.action === 'recount') parts.push(t(lang, 'recount', vars));
    else if (tx.action === 'set_price') parts.push(t(lang, 'set_price', { ...vars, p: fmtINR(tx.unit_price), pt: t(lang, tx.meta.price_type === 'cost_price' ? 'cost' : 'sell') }));
    else parts.push(t(lang, 'removed', { ...vars, r: t(lang, 'reasons')[tx.action] || tx.action }));
  }
  for (const p of result.products || []) {
    const st = stockState(p);
    const vars = { n: pname(p, lang), after: fmtQty(p.quantity), u: unitLabel(p.unit, lang) };
    const touchedDown = result.transactions.some((tx) => tx.product_id === p.id && tx.qty_delta < 0);
    if (!touchedDown) continue;
    if (st === 'low') alerts.push(t(lang, 'low', vars));
    else if (st === 'out') alerts.push(t(lang, 'out', vars));
    else if (st === 'negative') alerts.push(t(lang, 'negative', vars));
  }
  return { text: parts.join(' '), alerts };
}
