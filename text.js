// [shared] Script-agnostic text helpers used by the server AND the browser.
// Handles Latin (English / Hinglish / Tanglish), Devanagari and Tamil.

const DEV_DIGITS = '०१२३४५६७८९';
const TA_DIGITS = '௦௧௨௩௪௫௬௭௮௯';

export function asciiDigits(s) {
  return String(s)
    .replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)))
    .replace(/[௦-௯]/g, (d) => String(TA_DIGITS.indexOf(d)));
}

/** Lower-case, unify digits, drop punctuation. Keeps letters + combining marks of every script. */
export function normalize(s = '') {
  return asciiDigits(s ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[-_/'’`.]+/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const compact = (s) => normalize(s).replace(/\s+/g, '');

const DEV = {
  cons: {
    क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
    ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
    प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
    ष: 'sh', स: 's', ह: 'h', ळ: 'l',
  },
  nukta: { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f' },
  vowels: { अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e' },
  matras: { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' },
  marks: { 'ं': 'n', 'ँ': 'n', 'ः': 'h' },
  virama: '्',
  nuktaSign: '़',
};
const TA = {
  cons: {
    க: 'k', ங: 'ng', ச: 's', ஞ: 'nj', ட: 't', ண: 'n', த: 'th', ந: 'n', ப: 'p', ம: 'm',
    ய: 'y', ர: 'r', ல: 'l', வ: 'v', ழ: 'l', ள: 'l', ற: 'r', ன: 'n', ஜ: 'j', ஷ: 'sh', ஸ: 's', ஹ: 'h',
  },
  nukta: {},
  vowels: { அ: 'a', ஆ: 'aa', இ: 'i', ஈ: 'ee', உ: 'u', ஊ: 'oo', எ: 'e', ஏ: 'e', ஐ: 'ai', ஒ: 'o', ஓ: 'o', ஔ: 'au' },
  matras: { 'ா': 'aa', 'ி': 'i', 'ீ': 'ee', 'ு': 'u', 'ூ': 'oo', 'ெ': 'e', 'ே': 'e', 'ை': 'ai', 'ொ': 'o', 'ோ': 'o', 'ௌ': 'au' },
  marks: { 'ஃ': 'h' },
  virama: '்',
  nuktaSign: null,
};

const isDev = (c) => c >= 'ऀ' && c <= 'ॿ';
const isTa = (c) => c >= '஀' && c <= '௿';
const tableFor = (c) => (isDev(c) ? DEV : isTa(c) ? TA : null);
export const hasIndicScript = (s) => /[ऀ-ॿ஀-௿]/.test(s);

/** Rough Devanagari/Tamil → Latin transliteration, good enough for fuzzy matching. */
export function translit(input) {
  const chars = [...String(input).normalize('NFC')];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const T = tableFor(c);
    if (!T) {
      out += c;
      continue;
    }
    if (T.cons[c]) {
      let base = T.cons[c];
      if (T.nuktaSign && chars[i + 1] === T.nuktaSign) {
        base = T.nukta[c] || base;
        i++;
      }
      const nx = chars[i + 1];
      if (nx === T.virama) {
        out += base;
        i++;
      } else if (nx && T.matras[nx]) {
        out += base + T.matras[nx];
        i++;
      } else {
        const wordEnds = !nx || !tableFor(nx); // schwa deletion at word end
        out += base + (wordEnds ? '' : 'a');
      }
    } else if (T.vowels[c]) out += T.vowels[c];
    else if (T.marks[c]) out += T.marks[c];
    else if (c === T.virama || c === T.nuktaSign) {
      /* stray sign */
    } else out += c;
  }
  return out;
}

/**
 * Lossy "sound key" absorbing Indian accent and recogniser variation:
 * voiced/unvoiced pairs, aspiration, s/sh/ch, z/j, f/ph, v/w, vowel length,
 * doubled letters and the epenthetic final "u" of Tamil-English ("packetu").
 */
export function loose(s) {
  let t = translit(normalize(s));
  t = t.replace(/[^a-z0-9 ]/g, '');
  t = t
    .replace(/ck/g, 'k')
    .replace(/chh|ch/g, 'C')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/C/g, 's')
    .replace(/sh/g, 's')
    .replace(/ph/g, 'f')
    .replace(/([kgtdbpj])h/g, '$1')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/g/g, 'k')
    .replace(/d/g, 't')
    .replace(/b/g, 'p')
    .replace(/j/g, 's')
    .replace(/ee|ii/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/ai|ay|ei|ae/g, 'e')
    .replace(/au|ou/g, 'o')
    .replace(/y\b/g, 'i')
    .replace(/(.)\1+/g, '$1')
    .replace(/\b(\w{4,})u\b/g, '$1');
  return t.replace(/\s+/g, ' ').trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = [...a];
  const B = [...b];
  return 1 - levenshtein(A, B) / Math.max(A.length, B.length);
}

export const titleCase = (s) =>
  String(s)
    .trim()
    .split(/\s+/)
    .map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');

export const round = (n, d = 3) => (n == null || !Number.isFinite(n) ? n : Math.round(n * 10 ** d) / 10 ** d);
