// Demo catalogue for a typical kirana store + a deterministic sales history.
// Aliases mix English, Hinglish, Devanagari, Tanglish and Tamil script —
// including how speech recognisers write English brand names in each script.
export const SEED_PRODUCTS = [
  { name: 'Maggi Noodles', local: { hi: 'मैगी', ta: 'மேகி' }, unit: 'packet', quantity: 24, cost: 12, sell: 14, low: 10, category: 'Snacks',
    aliases: ['maggi', 'maggie', 'meggi', 'noodles', 'मैगी', 'मेगी', 'नूडल्स', 'மேகி', 'மேக்கி', 'மாகி', 'நூடுல்ஸ்'] },
  { name: 'Sugar', local: { hi: 'चीनी', ta: 'சர்க்கரை' }, unit: 'kg', quantity: 18, cost: 40, sell: 45, low: 5, category: 'Staples',
    aliases: ['sugar', 'cheeni', 'chini', 'shakkar', 'sakkarai', 'sarkkarai', 'चीनी', 'शक्कर', 'शुगर', 'சர்க்கரை', 'சக்கரை', 'சீனி', 'சுகர்'] },
  { name: 'Atta', local: { hi: 'आटा', ta: 'கோதுமை மாவு' }, unit: 'kg', quantity: 30, cost: 32, sell: 38, low: 10, category: 'Staples',
    aliases: ['atta', 'aata', 'wheat flour', 'godhumai maavu', 'आटा', 'गेहूं का आटा', 'கோதுமை மாவு', 'ஆட்டா'] },
  { name: 'Rice', local: { hi: 'चावल', ta: 'அரிசி' }, unit: 'kg', quantity: 25, cost: 50, sell: 60, low: 10, category: 'Staples',
    aliases: ['rice', 'chawal', 'chaawal', 'arisi', 'चावल', 'राइस', 'அரிசி', 'ரைஸ்'] },
  { name: 'Toor Dal', local: { hi: 'तूर दाल', ta: 'துவரம் பருப்பு' }, unit: 'kg', quantity: 8, cost: 120, sell: 140, low: 5, category: 'Staples',
    aliases: ['toor dal', 'tur dal', 'arhar dal', 'dal', 'daal', 'paruppu', 'तूर दाल', 'अरहर दाल', 'दाल', 'துவரம் பருப்பு', 'பருப்பு'] },
  { name: 'Amul Milk', local: { hi: 'अमूल दूध', ta: 'அமுல் பால்' }, unit: 'packet', quantity: 12, cost: 30, sell: 33, low: 10, category: 'Dairy',
    aliases: ['milk', 'amul', 'amul milk', 'doodh', 'dudh', 'paal', 'दूध', 'अमूल', 'मिल्क', 'பால்', 'அமுல்', 'மில்க்'] },
  { name: 'Parle-G', local: { hi: 'पारले जी', ta: 'பார்லே ஜி' }, unit: 'packet', quantity: 40, cost: 4.5, sell: 5, low: 15, category: 'Snacks',
    aliases: ['parle g', 'parle', 'parleg', 'parle ji', 'biscuit', 'biscuits', 'पारले', 'पारले जी', 'बिस्कुट', 'பார்லே', 'பார்லே ஜி', 'பிஸ்கட்'] },
  { name: 'Tata Salt', local: { hi: 'टाटा नमक', ta: 'டாடா உப்பு' }, unit: 'packet', quantity: 15, cost: 22, sell: 28, low: 5, category: 'Staples',
    aliases: ['salt', 'tata salt', 'namak', 'uppu', 'नमक', 'टाटा नमक', 'உப்பு'] },
  { name: 'Fortune Oil', local: { hi: 'फॉर्च्यून तेल', ta: 'பார்ச்சூன் எண்ணெய்' }, unit: 'l', quantity: 10, cost: 140, sell: 155, low: 4, category: 'Staples',
    aliases: ['oil', 'fortune', 'fortune oil', 'tel', 'tail', 'ennai', 'तेल', 'फॉर्च्यून', 'ऑयल', 'எண்ணெய்', 'எண்ணை', 'ஆயில்'] },
  { name: 'Surf Excel', local: { hi: 'सर्फ एक्सेल', ta: 'சர்ஃப் எக்செல்' }, unit: 'packet', quantity: 6, cost: 95, sell: 110, low: 4, category: 'Household',
    aliases: ['surf', 'surf excel', 'detergent', 'washing powder', 'सर्फ', 'சர்ஃப்'] },
  { name: 'Lux Soap', local: { hi: 'लक्स साबुन', ta: 'லக்ஸ் சோப்பு' }, unit: 'piece', quantity: 20, cost: 32, sell: 38, low: 6, category: 'Personal care',
    aliases: ['lux', 'soap', 'sabun', 'soppu', 'लक्स', 'साबुन', 'லக்ஸ்', 'சோப்பு'] },
  { name: 'Colgate', local: { hi: 'कोलगेट', ta: 'கோல்கேட்' }, unit: 'piece', quantity: 9, cost: 85, sell: 99, low: 4, category: 'Personal care',
    aliases: ['colgate', 'toothpaste', 'manjan', 'कोलगेट', 'टूथपेस्ट', 'கோல்கேட்'] },
  { name: 'Eggs', local: { hi: 'अंडे', ta: 'முட்டை' }, unit: 'piece', quantity: 60, cost: 6, sell: 7, low: 24, category: 'Dairy',
    aliases: ['egg', 'eggs', 'anda', 'ande', 'muttai', 'अंडा', 'अंडे', 'முட்டை'] },
  { name: 'Bread', local: { hi: 'ब्रेड', ta: 'பிரெட்' }, unit: 'packet', quantity: 3, cost: 35, sell: 40, low: 5, category: 'Bakery',
    aliases: ['bread', 'pav', 'double roti', 'ब्रेड', 'डबल रोटी', 'பிரெட்', 'ரொட்டி'] },
  { name: 'Tata Tea', local: { hi: 'टाटा चाय', ta: 'டாடா டீ' }, unit: 'packet', quantity: 7, cost: 130, sell: 150, low: 4, category: 'Beverages',
    aliases: ['tea', 'tata tea', 'chai', 'chai patti', 'tea powder', 'चाय', 'चाय पत्ती', 'டீ', 'டீ தூள்'] },
  { name: 'Kurkure', local: { hi: 'कुरकुरे', ta: 'குர்குரே' }, unit: 'packet', quantity: 0, cost: 9, sell: 10, low: 10, category: 'Snacks',
    aliases: ['kurkure', 'कुरकुरे', 'குர்குரே'] },
];

// Daily recorded-sales ranges [min, max]. Surf Excel and Colgate never sell
// (→ "no recorded sales"); Tata Tea sells rarely (→ "slow-moving").
const DAILY = {
  'Maggi Noodles': [0, 3], 'Parle-G': [1, 4], 'Amul Milk': [2, 5], Eggs: [2, 6], Bread: [0, 2], Sugar: [0, 2],
  Atta: [0, 2], Rice: [0, 2], 'Toor Dal': [0, 1], 'Tata Salt': [0, 1], 'Fortune Oil': [0, 1], 'Lux Soap': [0, 1], Kurkure: [0, 2],
};
const TEXTS = {
  sale: ['{q} {p} becha', 'sold {q} {p}', '{q} {p} vitten', '{q} {p} bech diye'],
  purchase: ['{q} {p} aaya', 'received {q} {p}', '{q} {p} vandhuchu'],
};

/** Deterministic pseudo-random history (no Math.random) so demos and tests are stable. */
export function seedHistory(nowMs, names, days = 40) {
  let s = 20261129;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const DAY = 86_400_000;
  const events = [];
  const push = (at, product, action, qty) => {
    if (at >= nowMs) return;
    const tpl = TEXTS[action][Math.floor(rand() * TEXTS[action].length)];
    events.push({ at, product, action, qty, text: tpl.replace('{q}', qty).replace('{p}', product) });
  };
  for (let d = days; d >= 0; d--) {
    const dayStart = nowMs - d * DAY - (nowMs % DAY) + 3.5 * 3600_000; // ≈ 09:00 IST
    for (const name of names) {
      const range = DAILY[name];
      if (!range) continue;
      if (name === 'Kurkure' && d < 3) continue; // sold out three days ago
      const n = range[0] + Math.floor(rand() * (range[1] - range[0] + 1));
      if (n > 0) push(dayStart + Math.floor(rand() * 11) * 3600_000, name, 'sale', n);
    }
    if (d % 5 === 0) push(dayStart + 3600_000, 'Amul Milk', 'purchase', 10);
    if (d % 10 === 0) push(dayStart + 3600_000, 'Eggs', 'purchase', 30);
    if (d === 20) push(dayStart + 5 * 3600_000, 'Tata Tea', 'sale', 1);
  }
  return events.sort((a, b) => a.at - b.at);
}
