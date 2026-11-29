// Offline multilingual language core: units, lexicon, product matching and the
// rule-based command parser. Understands English, Hindi and Tamil — in Latin,
// Devanagari or Tamil script — and any mix of them in one sentence.
import { normalize, loose, similarity, asciiDigits, round } from './text.js';

// ───────────────────────────── Units ─────────────────────────────
export const UNITS = ['piece', 'packet', 'kg', 'g', 'l', 'ml', 'dozen', 'bottle', 'box', 'carton', 'bag'];

const UNIT_ALIASES = {
  kg: 'kg kgs kilo kilos kilogram kilograms किलो केजी கிலோ',
  g: 'g gm gms gram grams ग्राम கிராம்',
  l: 'l ltr ltrs litre litres liter liters लीटर लिटर லிட்டர்',
  ml: 'ml mls millilitre milliliter एमएल மிலி',
  packet: 'packet packets pkt pkts pack packs packeton packetu paket पैकेट पैक பாக்கெட் பாக்கெட்டு பேக்',
  piece: 'piece pieces pc pcs nag पीस नग பீஸ்',
  dozen: 'dozen dozens darjan दर्जन டஜன்',
  bottle: 'bottle bottles botal बोतल பாட்டில்',
  box: 'box boxes dabba dabbe dabbon dibba dibbe tin tins डिब्बा डिब्बे डब्बा डब्बे டப்பா டின்',
  carton: 'carton cartons case crate peti petti पेटी பெட்டி',
  bag: 'bag bags bori boriyan bora sack moottai बोरी बोरा மூட்டை',
};
const UNIT_OF = new Map();
for (const [u, list] of Object.entries(UNIT_ALIASES)) for (const a of list.split(' ')) UNIT_OF.set(normalize(a), u);

/** Canonical unit for a token. Single letters ("g", "l") only count when allowShort (i.e. right after a number). */
export function canonicalUnit(token, { allowShort = true } = {}) {
  if (!token) return null;
  const t = normalize(token);
  if (!allowShort && [...t].length < 2) return null;
  return UNIT_OF.get(t) || null;
}

const EXACT = { kg: { g: 1000 }, g: { kg: 0.001 }, l: { ml: 1000 }, ml: { l: 0.001 }, dozen: { piece: 12 } };

/** Convert into the product's unit. Returns null when there is no safe conversion (never guesses). */
export function convert(qty, from, to, packSizes = {}) {
  if (qty == null) return null;
  if (!from || from === to) return { qty, kind: 'same' };
  if (EXACT[from]?.[to]) return { qty: round(qty * EXACT[from][to], 4), kind: 'exact' };
  const pack = Number(packSizes?.[from]);
  if (pack > 0) return { qty: round(qty * pack, 4), kind: 'pack' };
  return null;
}

export const UNIT_LABELS = {
  en: { piece: 'pc', packet: 'packet', kg: 'kg', g: 'g', l: 'L', ml: 'ml', dozen: 'dozen', bottle: 'bottle', box: 'box', carton: 'carton', bag: 'bag' },
  hi: { piece: 'पीस', packet: 'पैकेट', kg: 'किलो', g: 'ग्राम', l: 'लीटर', ml: 'एमएल', dozen: 'दर्जन', bottle: 'बोतल', box: 'डिब्बा', carton: 'पेटी', bag: 'बोरी' },
  ta: { piece: 'பீஸ்', packet: 'பாக்கெட்', kg: 'கிலோ', g: 'கிராம்', l: 'லிட்டர்', ml: 'மி.லி', dozen: 'டஜன்', bottle: 'பாட்டில்', box: 'டப்பா', carton: 'பெட்டி', bag: 'மூட்டை' },
};
export const unitLabel = (u, lang = 'en') => UNIT_LABELS[lang]?.[u] || UNIT_LABELS.en[u] || u || '';

// ───────────────────────────── Lexicon ─────────────────────────────
// Each word maps to one or more tags. Lists mix Roman Hinglish/Tanglish,
// Devanagari and Tamil script, plus English retail terms.
const TAG_WORDS = {
  SELL: `becha beche bechi bech bechna bik bika bike biki sold sell sells selling sale
    बेचा बेचे बेची बेच बिका बिके बिकी बिक
    vitten vithen vitthen vithachu vittachu vithuten vikkuthu vikkudhu pochu poachu
    விற்றேன் வித்தேன் விற்றது வித்தது விற்று வித்து விற்றோம் போச்சு விக்குது`,
  IN: `aaya aaye aayi aya aye ayi aai add added adding jodo jod joda kharida kharide kharidi
    purchase purchased bought received receive restock restocked mangaya mangwaya daalo dalo
    आया आए आये आई आयी जोड़ो जोड़ खरीदा खरीदे खरीदी मंगाया मंगवाया डालो
    vandhuchu vanthuchu vandhathu vanthathu vandhachu vanginen vaanginen vangitten serthu sethu podu
    வந்தது வந்துச்சு வந்தாச்சு வாங்கினேன் வாங்கியது சேர் சேர்த்து போடு`,
  DAMAGED: `toot tuta toota tooti tute toote kharab kharaab damaged damage broken broke spoiled spoilt leak
    टूट टूटा टूटे टूटी खराब ख़राब सड़ सड़ा
    udanjuchu udainthathu odanjuchu kettu kettupochu ketuduchu உடைஞ்சது உடைந்தது கெட்டு கெட்டுப்போச்சு`,
  EXPIRED: 'expire expired expiry एक्सपायर எக்ஸ்பையர் காலாவதி',
  RETURN: 'wapas vapas waapas return returned lautaya lauta वापस लौटा thiruppi thirupi திருப்பி ரிட்டர்ன்',
  CUSTOMER: 'customer grahak ग्राहक கஸ்டமர் வாடிக்கையாளர்',
  SUPPLIER: 'distributor supplier company dealer agency wholesaler vendor डिस्ट्रीब्यूटर सप्लायर கம்பெனி டீலர்',
  OWNUSE: 'ownuse',
  FREE: 'free muft scheme फ्री मुफ्त ஃப்ரீ இலவசம் ilavasam',
  PRICE: 'rate daam dam bhav price mrp keemat kimat vilai sellingprice costprice रेट दाम भाव कीमत प्राइस விலை ரேட்',
  COST: 'costprice',
  QUERY: 'kitna kitne kitni check batao bata कितना कितने कितनी बताओ evvalavu evlo evalo ethana ethanai எவ்வளவு எவ்ளோ எத்தனை',
  SETSTOCK: 'bacha bache bachi baki baaki left remaining kardo set बचा बचे बची बाकी irukku iruku meetham meethi இருக்கு இருக்கிறது மீதம் மீதி',
  KHATAM: `khatam khatm khalas finished खत्म ख़त्म खतम theernthuchu theernduchu theernthathu mudinjuchu mudinjathu
    தீர்ந்தது தீர்ந்துச்சு முடிஞ்சது முடிந்தது`,
  LOW: 'kam kami low lowstock short shortage कम कमी kammi kuraivu கம்மி குறைவு',
  SUMMARY: 'bikri sales kamai kamaya galla hisab hisaab revenue earnings बिक्री कमाई हिसाब गल्ला vyabaram vyaparam kanakku வியாபாரம் கணக்கு',
  SLOW: 'slow dheere dheeme deadstock methuva metuva மெதுவா धीरे',
  NEG: 'nahi nahin nai not no dont never नहीं ना illa illai இல்லை இல்ல vikkala vikkalai விக்கல விற்கல விற்கவில்லை',
  SEARCH: 'kaun kaunsa kaunse konsa konse which list kyakya dikhao show all sab saare search कौन कौनसा कौनसे दिखाओ सब எது எந்த',
  OVERVIEW: 'overview dashboard haal nilaimai हाल நிலைமை',
  CANCEL: 'cancel rehne rahne rehnedo chhodo chodo nevermind venam vendam वेंडाम रहने छोड़ो வேண்டாம் வேணாம்',
  YES: 'haan han haa yes yeah ok okay theek thik sahi sari correct confirm aama aamam हाँ हां ठीक सही சரி ஆமா ஆமாம்',
  NEW: 'naya nayi new add नया நியூ புதுசு pudhu',
};
// Tamil negative verb forms carry both meanings.
const EXTRA_TAGS = { vikkala: ['SELL', 'NEG'], vikkalai: ['SELL', 'NEG'], விக்கல: ['SELL', 'NEG'], விற்கல: ['SELL', 'NEG'], விற்கவில்லை: ['SELL', 'NEG'] };

const TAG_OF = new Map();
const addTag = (w, tag) => {
  const k = normalize(w);
  if (!k) return;
  if (!TAG_OF.has(k)) TAG_OF.set(k, new Set());
  TAG_OF.get(k).add(tag);
};
for (const [tag, list] of Object.entries(TAG_WORDS)) for (const w of list.split(/\s+/)) addTag(w, tag);
for (const [w, tags] of Object.entries(EXTRA_TAGS)) tags.forEach((t) => addTag(w, t));

const FILLER = new Set(
  `aaj abhi ab maine mene main mai hum humne ne ka ki ke ko se me mein par pe hai hain he tha the thi ho hua hue hui
   gaya gaye gayi gya gye gyi raha rahi rahe diya diye di de kar karo kiya kiye liya liye li le lo wala wale wali
   hone hona bhi to toh ji bhai bhaiya sir please plz zara thoda item items product products cheez saman samaan maal
   stock total sirf bas kuch kya dedo hoga hogi
   a an of is are was were i we have has had to for in on at it this that my our today now some any much many what me
   the from with got just
   आज अभी अब मैंने मैं हम ने का की के को से में पर पे है हैं था थे थी हो हुआ हुए हुई गया गए गई गयी गये रहा रही रहे
   दिया दिए कर करो किया लिया वाला वाले वाली होने भी तो जी भाई स्टॉक माल सामान चीज़ प्रोडक्ट कुछ क्या
   naan nan naanga innaiku innikki indru ippo ippa intha antha la le il ah aa um ku kku oda kitta pannu pannunga
   panni pannitten sei dhan than thaan kadai enna
   நான் இன்னைக்கு இன்று இப்போ இந்த அந்த ல பண்ணு பண்ணுங்க பண்ணிட்டேன் செய் தான் கடை என்ன ஸ்டாக்`
    .split(/\s+/)
    .map(normalize)
    .filter(Boolean),
);

const RUPEE = new Set('rupaye rupay rupaiye rupees rupee rupya rupiya rs inr ₹ रुपये रुपए रुपया रु rubai roobai rupai ரூபாய் ரூபா ரூ'.split(' ').map((w) => (w === '₹' ? w : normalize(w))));
const PER = new Set('per each prati har pratyek प्रति हर'.split(' ').map(normalize));
const SEPARATORS = new Set('aur and also phir then plus और फिर तथा matrum appuram apram மற்றும் அப்புறம்'.split(' ').map(normalize));
const PERIOD_UNITS = new Map([
  ...'din dino days day दिन naal naatkal நாள் நாட்கள்'.split(' ').map((w) => [normalize(w), 1]),
  ...'hafte hafta week weeks हफ्ते हफ़्ते vaaram வாரம்'.split(' ').map((w) => [normalize(w), 7]),
  ...'mahine mahina month months महीने masam maasam மாசம் மாதம்'.split(' ').map((w) => [normalize(w), 30]),
]);

const NUMBER_WORDS = {};
const num = (v, words) => words.split(/\s+/).forEach((w) => (NUMBER_WORDS[normalize(w)] = v));
num(1, 'ek one onnu ondru oru एक ஒன்று ஒரு ஒண்ணு');
num(2, 'do two rendu irandu randu दो இரண்டு ரெண்டு');
num(3, 'teen three moonu moondru munu तीन மூன்று மூணு');
num(4, 'char chaar four naalu nalu naangu चार நான்கு நாலு');
num(5, 'paanch panch five anju ainthu aindhu पांच पाँच ஐந்து அஞ்சு');
num(6, 'chhe che chheh six aaru छह छः छे ஆறு');
num(7, 'saat seven ezhu yezhu सात ஏழு');
num(8, 'aath eight ettu आठ எட்டு');
num(9, 'nau nine onbathu ombathu नौ ஒன்பது');
num(10, 'das dus ten pathu patthu दस பத்து');
num(11, 'gyarah eleven ग्यारह');
num(12, 'barah baarah twelve pannendu बारह பன்னிரண்டு');
num(15, 'pandrah fifteen padhinanju पंद्रह பதினைந்து');
num(20, 'bees twenty irupathu बीस இருபது');
num(25, 'pachees pachchis पच्चीस');
num(30, 'tees thirty muppathu तीस முப்பது');
num(40, 'chalis chaalis forty naarpathu चालीस நாற்பது');
num(50, 'pachas pachaas fifty aimbathu पचास ஐம்பது');
num(0.5, 'aadha adha half arai आधा அரை');
num(0.25, 'paav pav quarter पाव');
num(1.5, 'dedh dedha onnarai डेढ़ ஒன்றரை');
num(2.5, 'dhai dhaai ढाई');
const MULT = Object.fromEntries('sau hundred nooru सौ நூறு'.split(' ').map((w) => [normalize(w), 100]));
for (const w of 'hazaar hazar thousand aayiram हज़ार हजार ஆயிரம்'.split(' ')) MULT[normalize(w)] = 1000;
const PREFIX = { [normalize('saadhe')]: 0.5, [normalize('sadhe')]: 0.5, [normalize('साढ़े')]: 0.5, [normalize('sava')]: 0.25, [normalize('सवा')]: 0.25, [normalize('paune')]: -0.25, [normalize('पौने')]: -0.25 };
const TENS = new Set([20, 30, 40, 50, 60, 70, 80, 90]);

// Multi-word expressions collapsed to single tokens before tagging.
const PHRASES = [
  ['how much', 'kitna'], ['how many', 'kitna'], ['kya kya', 'kyakya'], ['क्या क्या', 'kyakya'], ['kaun kaun', 'kaun'],
  ['कौन कौन', 'kaun'], ['enna enna', 'kyakya'], ['என்ன என்ன', 'kyakya'],
  ['kar do', 'kardo'], ['kar dijiye', 'kardo'], ['कर दो', 'kardo'], ['de do', 'dedo'], ['दे दो', 'dedo'],
  ['aa gaya', 'aaya'], ['aa gaye', 'aaya'], ['aa gayi', 'aaya'], ['aa gya', 'aaya'], ['aa gye', 'aaya'],
  ['आ गया', 'aaya'], ['आ गए', 'aaya'], ['आ गई', 'aaya'], ['आ गये', 'aaya'], ['आ गयी', 'aaya'],
  ['bik gaya', 'becha'], ['bik gaye', 'becha'], ['bik gayi', 'becha'], ['bech diya', 'becha'], ['bech diye', 'becha'],
  ['bech di', 'becha'], ['बिक गया', 'becha'], ['बिक गए', 'becha'], ['बिक गई', 'becha'], ['बेच दिया', 'becha'], ['बेच दिए', 'becha'],
  ['out of stock', 'khatam'], ['low stock', 'lowstock'], ['running low', 'lowstock'],
  ['cost price', 'costprice'], ['purchase price', 'costprice'], ['buying price', 'costprice'], ['kharid rate', 'costprice'],
  ['khareed rate', 'costprice'], ['kharid daam', 'costprice'], ['खरीद रेट', 'costprice'], ['vaangina vilai', 'costprice'],
  ['selling price', 'sellingprice'], ['sale price', 'sellingprice'], ['bikri rate', 'sellingprice'],
  ['ghar ke liye', 'ownuse'], ['घर के लिए', 'ownuse'], ['own use', 'ownuse'], ['khud ke liye', 'ownuse'],
  ['veetuku', 'ownuse'], ['வீட்டுக்கு', 'ownuse'], ['dead stock', 'deadstock'], ['slow moving', 'slow'],
  ['not selling', 'nahi bik'], ['pichhle mahine', 'period30'], ['pichle mahine', 'period30'], ['last month', 'period30'],
  ['पिछले महीने', 'period30'], ['pona maasam', 'period30'], ['போன மாசம்', 'period30'], ['is mahine', 'period30'],
  ['this month', 'period30'], ['pichhle hafte', 'period7'], ['pichle hafte', 'period7'], ['last week', 'period7'],
  ['पिछले हफ्ते', 'period7'], ['pona vaaram', 'period7'], ['போன வாரம்', 'period7'], ['this week', 'period7'],
].map(([a, b]) => [` ${a.normalize('NFC').toLowerCase()} `, ` ${b} `]);

const ORDINALS = new Map([
  ...'pehla pahla first pehle முதல் पहला'.split(' ').map((w) => [normalize(w), 0]),
  ...'doosra dusra second doosre ரெண்டாவது दूसरा'.split(' ').map((w) => [normalize(w), 1]),
  ...'teesra tisra third மூணாவது तीसरा'.split(' ').map((w) => [normalize(w), 2]),
]);

// ───────────────────────────── Tokenising ─────────────────────────────
export function tokenize(chunk) {
  let s = asciiDigits(chunk).normalize('NFC').toLowerCase();
  s = s.replace(/₹/g, ' ₹ ').replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  s = s.replace(/(\d)\.(\d)/g, '$1\u0001$2');
  s = s.replace(/(\d)(?=[^\d\s\u0001])/gu, '$1 ').replace(/([^\d\s\u0001₹])(?=\d)/gu, '$1 ');
  s = s.replace(/[-_/'’`.]+/g, ' ').replace(/[^\p{L}\p{M}\p{N}\s\u0001₹]/gu, ' ').replace(/\u0001/g, '.');
  s = ` ${s.replace(/\s+/g, ' ').trim()} `;
  for (const [a, b] of PHRASES) s = s.split(a).join(b);
  return s.trim().split(' ').filter(Boolean);
}

function numVal(tok) {
  if (tok == null) return null;
  if (/^\d+(\.\d+)?$/.test(tok)) return Number(tok);
  if (NUMBER_WORDS[tok] != null) return NUMBER_WORDS[tok];
  if (MULT[tok] != null) return MULT[tok];
  return null;
}

/** Find numbers (digits or words in any of the three languages) with their token span. */
export function extractNumbers(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const start = i;
    let prefix = 0;
    if (PREFIX[tokens[i]] != null && numVal(tokens[i + 1]) != null) {
      prefix = PREFIX[tokens[i]];
      i++;
    }
    let v = numVal(tokens[i]);
    if (v == null) {
      i = start;
      continue;
    }
    if (MULT[tokens[i + 1]] != null && MULT[tokens[i]] == null) {
      v *= MULT[tokens[i + 1]];
      i++;
      const add = numVal(tokens[i + 1]);
      if (add != null && add < 100 && MULT[tokens[i + 1]] == null) {
        v += add;
        i++;
      }
    } else if (TENS.has(v)) {
      const add = numVal(tokens[i + 1]);
      if (add != null && add >= 1 && add <= 9 && Number.isInteger(add)) {
        v += add;
        i++;
      }
    }
    out.push({ start, end: i, value: round(v + prefix, 4) });
  }
  return out;
}

// ───────────────────────────── Product matching ─────────────────────────────
const termOf = (s) => {
  const norm = normalize(s);
  return { norm, compact: norm.replace(/\s+/g, ''), loose: loose(s).replace(/\s+/g, ''), tokens: norm.split(' ').filter(Boolean) };
};

export function buildIndex(products) {
  return products
    .filter((p) => !p.archived)
    .map((p) => ({
      p,
      terms: [p.name, ...Object.values(p.local_names || {}), ...(p.aliases || [])].filter(Boolean).map(termOf),
    }));
}

function scoreTerm(q, t) {
  if (!q.compact || !t.compact) return 0;
  if (q.compact === t.compact) return 1;
  const qLen = [...q.compact].length;
  const tLen = [...t.compact].length;
  let s = Math.max(similarity(q.compact, t.compact), q.loose && t.loose ? similarity(q.loose, t.loose) * 0.95 : 0);
  if (q.loose.length >= 3 && q.loose === t.loose) s = Math.max(s, 0.9);
  // The query is a shorter form of the name: "dal" → "toor dal".
  if (qLen >= 3 && q.tokens.every((x) => t.tokens.includes(x))) s = Math.max(s, 0.86);
  // Grammatical suffix on a single word: "maggiyai", "மேகியை", "riceu".
  if (q.tokens.length === 1 && tLen >= 3 && q.compact.startsWith(t.compact) && qLen - tLen <= 4) s = Math.max(s, 0.88);
  // The query has extra words the name lacks ("amul butter" vs "amul"): never more than a weak hint.
  if (q.tokens.length > t.tokens.length && t.tokens.every((x) => q.tokens.includes(x))) s = Math.min(s, 0.6);
  return s;
}

export const MATCH = { INFERRED: 0.82, LEAD: 0.06, SUGGEST: 0.58 };

/**
 * Match what was heard against the catalogue.
 * status: exact (said) | inferred (one confident fuzzy match) | ambiguous (ask) | none
 */
export function matchProduct(heard, index) {
  const q = termOf(heard || '');
  if (!q.compact) return { status: 'none', product: null, candidates: [] };
  const ranked = index
    .map(({ p, terms }) => ({ p, score: Math.max(0, ...terms.map((t) => scoreTerm(q, t))) }))
    .filter((r) => r.score >= MATCH.SUGGEST)
    .sort((a, b) => b.score - a.score);
  const candidates = ranked.slice(0, 4).map((r) => ({ id: r.p.id, name: r.p.name, score: round(r.score, 2) }));
  const [top, second] = ranked;
  if (!top) return { status: 'none', product: null, candidates };
  if (top.score === 1 && (!second || second.score < 1)) return { status: 'exact', product: top.p, candidates };
  if (top.score >= MATCH.INFERRED && (!second || top.score - second.score >= MATCH.LEAD)) return { status: 'inferred', product: top.p, candidates };
  return { status: 'ambiguous', product: null, candidates };
}

/** Search: every product reasonably matching a brand, category or partial name. */
export function searchProducts(query, index, { limit = 30 } = {}) {
  const q = termOf(query || '');
  if (!q.compact) return index.map((x) => x.p).slice(0, limit);
  return index
    .map(({ p, terms }) => {
      const all = [...terms, termOf(p.category || '')];
      let score = Math.max(0, ...all.map((t) => scoreTerm(q, t)));
      if (all.some((t) => t.tokens.some((tok) => tok.startsWith(q.compact) || q.tokens.includes(tok)))) score = Math.max(score, 0.8);
      return { p, score };
    })
    .filter((r) => r.score >= 0.65)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.p);
}

// ───────────────────────────── Command parsing ─────────────────────────────
const MUTATIONS = new Set(['sale', 'purchase', 'customer_return', 'free_in', 'damaged', 'expired', 'supplier_return', 'own_use', 'recount', 'set_price']);
export const ACTIONS_IN = new Set(['purchase', 'customer_return', 'free_in']);
export const ACTIONS_OUT = new Set(['sale', 'damaged', 'expired', 'supplier_return', 'own_use']);
export const isMutation = (a) => MUTATIONS.has(a);

function analyzeSegment(tokens) {
  const used = new Set();
  const tags = new Set();
  let period = null;
  tokens.forEach((t, i) => {
    TAG_OF.get(t)?.forEach((g) => tags.add(g));
    const m = /^period(\d+)$/.exec(t);
    if (m) {
      period = Number(m[1]);
      used.add(i);
    }
  });

  let qty = null;
  let unitHeard = null;
  let price = null;
  let priceKind = null;
  const mark = (a, b = a) => {
    for (let k = a; k <= b; k++) used.add(k);
  };

  for (const n of extractNumbers(tokens)) {
    const next = tokens[n.end + 1];
    const prev = tokens[n.start - 1];
    if (next && PERIOD_UNITS.has(next)) {
      period = n.value * PERIOD_UNITS.get(next);
      mark(n.start, n.end + 1);
      continue;
    }
    if (RUPEE.has(prev) || RUPEE.has(next)) {
      mark(n.start, n.end);
      let after = n.end + 1;
      if (RUPEE.has(next)) mark(after++);
      if (RUPEE.has(prev)) mark(n.start - 1);
      let perUnit = false;
      if (PER.has(tokens[after])) {
        perUnit = true;
        mark(after++);
      }
      if (canonicalUnit(tokens[after], { allowShort: false })) {
        perUnit = true;
        mark(after);
      }
      price = n.value;
      priceKind = perUnit ? 'per_unit' : 'total';
      continue;
    }
    if (qty == null) {
      qty = n.value;
      mark(n.start, n.end);
      const u = canonicalUnit(next);
      if (u) {
        unitHeard = u;
        mark(n.end + 1);
      }
      continue;
    }
    if (price == null) {
      price = n.value;
      priceKind = tags.has('PRICE') ? 'per_unit' : 'total';
      mark(n.start, n.end);
    }
  }
  // "Maggi ka rate 15 kar do": with a price word, a bare number is the price.
  if (tags.has('PRICE') && price == null && qty != null && !unitHeard) {
    price = qty;
    priceKind = 'per_unit';
    qty = null;
  }
  // Unit somewhere else in the segment: "5 biscuit packet".
  if (qty != null && !unitHeard) {
    tokens.forEach((t, i) => {
      if (!unitHeard && !used.has(i)) {
        const u = canonicalUnit(t, { allowShort: false });
        if (u) {
          unitHeard = u;
          used.add(i);
        }
      }
    });
  }

  const words = tokens.filter(
    (t, i) =>
      !used.has(i) &&
      !TAG_OF.has(t) &&
      !FILLER.has(t) &&
      !RUPEE.has(t) &&
      !PER.has(t) &&
      numVal(t) == null &&
      !canonicalUnit(t, { allowShort: false }),
  );
  return { tags, qty, unitHeard, price, priceKind, period, phrase: words.join(' ') };
}

function classify(a) {
  const t = a.tags;
  const has = (x) => t.has(x);
  const product = a.phrase;
  const base = { product_heard: product || null, quantity: a.qty, unit_heard: a.unitHeard, price: a.price, price_kind: a.priceKind, period_days: a.period };

  if (has('CANCEL') && !product && a.qty == null) return { ...base, intent: 'cancel' };
  if (has('OVERVIEW')) return { ...base, intent: 'overview' };
  if (has('NEG') && (has('SELL') || has('IN'))) {
    // "Maggi nahi bika" must never change stock.
    if (product && !has('SEARCH')) return { ...base, intent: 'unknown', reason: 'negated' };
    return { ...base, intent: 'slow_moving', period_days: a.period || 30 };
  }
  if (has('SLOW')) return { ...base, intent: 'slow_moving', period_days: a.period || 30 };
  if ((has('SUMMARY') && !product) || (has('SELL') && has('QUERY') && !product)) return { ...base, intent: 'sales_summary', period_days: a.period || 1 };
  if ((has('LOW') || has('KHATAM')) && !product && a.qty == null) return { ...base, intent: 'low_stock' };
  if (has('SEARCH') && !has('SELL') && !has('IN')) return { ...base, intent: 'search', query: product || '' };
  if (has('PRICE')) {
    if (a.price != null) return { ...base, intent: 'change', action: 'set_price', price_kind: 'per_unit', price_type: has('COST') ? 'cost' : 'sell', quantity: null };
    if (product) return { ...base, intent: 'query_stock' };
  }
  if (has('DAMAGED')) return { ...base, intent: 'change', action: 'damaged' };
  if (has('EXPIRED')) return { ...base, intent: 'change', action: 'expired' };
  if (has('RETURN')) {
    if (has('CUSTOMER')) return { ...base, intent: 'change', action: 'customer_return' };
    if (has('SUPPLIER')) return { ...base, intent: 'change', action: 'supplier_return' };
    return { ...base, intent: 'change', action: null, action_options: ['customer_return', 'supplier_return'] };
  }
  if (has('OWNUSE')) return { ...base, intent: 'change', action: 'own_use' };
  if (has('FREE')) return { ...base, intent: 'change', action: 'free_in' };
  if (has('SELL')) return { ...base, intent: 'change', action: 'sale' };
  if (has('IN')) return { ...base, intent: 'change', action: 'purchase' };
  if (has('KHATAM') && product) return { ...base, intent: 'change', action: 'recount', quantity: 0, unit_heard: null, khatam: true };
  if (has('SETSTOCK') && a.qty != null) return { ...base, intent: 'change', action: 'recount' };
  if (product && a.qty == null && (has('QUERY') || has('SETSTOCK') || true)) return { ...base, intent: 'query_stock' };
  if (product || a.qty != null) return { ...base, intent: 'change', action: null }; // action not stated → ask
  return { ...base, intent: 'unknown' };
}

function splitSegments(text) {
  const chunks = String(text).replace(/(?<!\d)\.|\.(?!\d)/g, ',').split(/[,;।|\n]+/);
  const segs = [];
  for (const c of chunks) {
    let cur = [];
    for (const tok of tokenize(c)) {
      if (SEPARATORS.has(tok)) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push(tok);
    }
    if (cur.length) segs.push(cur);
  }
  return segs;
}

/**
 * Parse one transcript into provider-neutral candidate actions.
 * Hindi and Tamil are verb-final, so a segment without a verb inherits the
 * action of the nearest following (then preceding) segment:
 * "2 Maggi aur 3 Parle-G becha" → two sales. If none exists the action stays
 * null and the user is asked — it is never defaulted.
 */
export function parseCommand(text) {
  const actions = splitSegments(text).map((seg) => classify(analyzeSegment(seg)));
  const changes = actions.map((a, i) => (a.intent === 'change' && a.action ? i : -1)).filter((i) => i >= 0);
  actions.forEach((a, i) => {
    if (a.intent === 'change' && !a.action && !a.action_options) {
      const donor = changes.find((j) => j > i) ?? [...changes].reverse().find((j) => j < i);
      if (donor != null) {
        a.action = actions[donor].action;
        a.action_inherited = true;
      }
    }
    // A product-only segment next to a change ("2 Maggi aur Parle-G becha") is part of it, not a question.
    if (a.intent === 'query_stock' && changes.length && a.quantity == null) {
      const donor = changes.find((j) => j > i) ?? [...changes].reverse().find((j) => j < i);
      if (donor != null && !actions[donor].product_heard) Object.assign(a, { intent: 'change', action: actions[donor].action });
    }
  });
  const out = actions.filter((a) => !(a.intent === 'unknown' && !a.product_heard && a.quantity == null && actions.length > 1));
  return out.length ? out : [{ intent: 'unknown' }];
}

/** Choose the most plausible of several recogniser alternatives using the catalogue. */
export function parseBest(alternatives, index) {
  let best = null;
  alternatives.forEach((alt, rank) => {
    const text = typeof alt === 'string' ? alt : alt.text;
    if (!text || !text.trim()) return;
    const actions = parseCommand(text);
    let score = -rank * 0.05;
    for (const a of actions) {
      if (a.intent === 'unknown') score -= 1;
      else score += 0.5;
      if (a.product_heard) {
        const m = matchProduct(a.product_heard, index);
        score += { exact: 2, inferred: 1.2, ambiguous: 0.3, none: 0 }[m.status];
      }
    }
    if (!best || score > best.score) best = { text, actions, score };
  });
  return best || { text: '', actions: [{ intent: 'unknown' }], score: 0 };
}

// ───────────────────────────── Clarification answers ─────────────────────────────
/**
 * Interpret a short spoken/typed answer to a pending question.
 * @param {string} text
 * @param {{field:string, options?:Array<{value:any,label:string}>}} question
 * @returns {{cancel?:true}|{value:any}|null}
 */
export function interpretAnswer(text, question) {
  const tokens = tokenize(text);
  const tags = new Set();
  tokens.forEach((t) => TAG_OF.get(t)?.forEach((g) => tags.add(g)));
  if (tags.has('CANCEL')) return { cancel: true };
  const options = question.options || [];
  const firstNumber = extractNumbers(tokens)[0]?.value ?? null;

  switch (question.field) {
    case 'product': {
      const ord = tokens.map((t) => ORDINALS.get(t)).find((v) => v != null);
      if (ord != null && options[ord]) return { value: options[ord].value };
      if (tags.has('NEW')) {
        const create = options.find((o) => o.value === 'new');
        if (create) return { value: 'new' };
      }
      const pseudo = options
        .filter((o) => o.value !== 'new' && o.value !== 'skip')
        .map((o) => ({ p: { id: o.value, name: o.label, aliases: o.aliases || [] }, terms: [o.label, ...(o.aliases || [])].map(termOf) }));
      const words = tokens.filter((t) => !FILLER.has(t) && !TAG_OF.has(t)).join(' ');
      let best = null;
      for (const x of pseudo) {
        const q = termOf(words);
        const s = Math.max(0, ...x.terms.map((t) => Math.max(scoreTerm(q, t), t.tokens.some((tok) => q.tokens.includes(tok)) ? 0.75 : 0)));
        if (s >= 0.6 && (!best || s > best.s)) best = { v: x.p.id, s };
      }
      return best ? { value: best.v } : null;
    }
    case 'action': {
      const a = classify(analyzeSegment(tokens));
      if (a.action && (!options.length || options.some((o) => o.value === a.action))) return { value: a.action };
      return null;
    }
    case 'unit': {
      const u = tokens.map((t) => canonicalUnit(t)).find(Boolean);
      return u ? { value: u } : null;
    }
    case 'confirm_new':
      if (tags.has('YES') || tags.has('NEW')) return { value: true };
      if (tags.has('NEG')) return { value: false };
      return null;
    default: // quantity, price, pack_size
      return firstNumber != null ? { value: firstNumber } : null;
  }
}
