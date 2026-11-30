// Stock Saathi — client app (vanilla JS, no build step).
// Flow: speak/type → /api/commands → answers or a draft → clarify/edit →
// confirm → /api/drafts/commit (idempotent) → visual + spoken confirmation.
// Success is shown ONLY after the server returns a stored batch.

// ═══════════════ Utilities ═══════════════
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full / private mode */
  }
};
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const fmt = (n) => (n == null ? '–' : String(Math.round(n * 1000) / 1000));
const inr = (n) => (n == null ? '–' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

// ═══════════════ Text (EN / हिन्दी / தமிழ்) ═══════════════
const STR = {
  en: {
    tab_bolo: 'Bolo', tab_stock: 'Stock', tab_khata: 'Khata', tab_overview: 'Overview',
    tap_speak: 'Tap & speak', listening: 'Listening… tap to stop', thinking: 'Understanding…', type_here: 'Or type: 2 Maggi becha', send: 'Send',
    try_saying: 'Try saying', today_sales: "Today's sales", low_items: 'Low / out', last_entry: 'Last entry', none: 'None yet',
    confirm: '✓ Confirm', cancel: 'Cancel', check_entry: 'Check entry', heard: 'Heard', saving: 'Saving…', checking: 'Checking if it was saved…',
    product: 'Item', qty: 'Qty', amount: 'Amount ₹', unit_price: 'Price ₹', price_type: 'Price for', sell: 'Selling', cost: 'Cost',
    choose_product: '— choose item —', new_item: '+ New item', remove: 'Remove line', more: 'More…', pack_size: 'per', remember: 'Remember for this item',
    answer_voice: '🎙 Answer', saved: 'Saved', undo: 'Undo', undone: 'Undone. Stock restored.', undo_failed: 'Undo failed — nothing changed.',
    not_saved: 'Not saved', not_saved_conn: 'Not saved — no connection. Your entry is kept; tap Confirm to retry.', unknown_outcome: 'Could not confirm whether it was saved. Your entry is kept — tap Confirm to retry safely.',
    online: 'Online', basic: 'Basic mode', offline: 'Offline', basic_note: 'AI unavailable — using offline understanding.',
    voice_unsupported: 'Voice input is not available in this browser — please type.', mic_blocked: 'Microphone is blocked. Allow it in browser settings, or type.', no_speech: "Didn't catch that — tap and try again.", network_voice: 'Voice needs internet — please type instead.', voice_https: 'Voice needs HTTPS or localhost — please type.',
    search: 'Search: चीनी, sakkarai, sug…', all: 'All', low: 'Low', out: 'Out', recent: 'New', add_item: '+ Add item', name: 'Name', unit: 'Unit', sell_price: 'Selling price ₹', cost_price: 'Cost price ₹', low_level: 'Low-stock level', category: 'Category',
    local_hi: 'Hindi name', local_ta: 'Tamil name', aliases: 'Other names (comma separated)', opening: 'Opening stock', save: 'Save', recount: 'Recount', set_to: 'Set stock to', adjust: 'Adjust', history: 'History', archive: 'Archive item',
    stock_change: 'Stock change', empty_list: 'No items found.', khata_empty: 'No entries yet.', export_csv: 'Export CSV', voice: 'voice', text: 'typed', manual: 'manual',
    t_products: 'Products', t_value: 'Stock value (cost)', t_low: 'Low stock', t_out: 'Out / below zero', t_today: 'Today (recorded)', recent_tx: 'Recent entries', top_sellers: 'Top sellers today',
    reorder: 'Reorder list', share_wa: 'Share on WhatsApp', slow: 'Slow-moving (30 days)', no_sales: 'No recorded sales', slow_items: 'Slow-moving', cant_tell: "Can't tell", insufficient: 'Not enough records to judge.',
    coverage: 'Based on records for {a} of {d} days.', days_stock: '~{n} days of stock', money_tied: '{v} tied up', recount_drop: 'stock dropped on recount — sales may be unrecorded', last_sold: 'last sold {d}', never: 'never',
    settings: 'Settings', app_lang: 'App language', voice_lang: 'Voice input language', speak: 'Spoken replies', autosave: 'Auto-save when everything was clearly said', shop: 'Shop name', providers: 'Services',
    choose_lang: 'Choose your language', reorder_msg: 'Order list from {shop}:', mute_hint: 'Undo available',
    src_said: 'said', src_user: 'set by you', src_inferred: 'check', src_new: 'new item', src_missing: 'needed',
    w_negative_stock: 'Stock will go below zero.', w_no_price: 'No selling price — amount left blank.', need_product: 'Choose the item', need_action: 'Choose what happened', need_quantity: 'Enter quantity', need_pack_size: 'Enter pack size', need_unit: 'Choose unit', need_price: 'Enter price',
    a_sale: 'Sold', a_purchase: 'Received', a_customer_return: 'Customer return', a_free_in: 'Free / scheme', a_damaged: 'Damaged', a_expired: 'Expired', a_supplier_return: 'To supplier', a_own_use: 'Own use', a_recount: 'Recount', a_set_price: 'Set price', a_create: 'New item', a_edit: 'Edited',
    ex: ['Aaj 20 packet Maggi stock mein add karo', '5 biscuit packet aur 2 tel ke dabbe bech diye', 'Kitna Amul butter bacha hai?', 'Kaunsa stock pichhle mahine se nahi bik raha?'],
    add_offer: '+ Add "{n}"', err: 'Something went wrong. Nothing was saved.',
    install_title: 'Install Stock Saathi', install_body: 'Add it to your home screen. It opens full screen, like an app.', install_btn: 'Install', install_later: 'Not now',
    install_ios: 'Tap Share ⬆️, then "Add to Home Screen".', install_manual: 'Open the browser menu ⋮ and tap "Install app" or "Add to Home screen".',
  },
  hi: {
    tab_bolo: 'बोलो', tab_stock: 'स्टॉक', tab_khata: 'खाता', tab_overview: 'सारांश',
    tap_speak: 'टैप करके बोलिए', listening: 'सुन रहा हूँ… रोकने के लिए टैप करें', thinking: 'समझ रहा हूँ…', type_here: 'या लिखें: 2 मैगी बेचा', send: 'भेजें',
    try_saying: 'ऐसे बोलें', today_sales: 'आज की बिक्री', low_items: 'कम / ख़त्म', last_entry: 'आख़िरी एंट्री', none: 'अभी कुछ नहीं',
    confirm: '✓ हाँ, सेव करो', cancel: 'रद्द करें', check_entry: 'एंट्री जाँचें', heard: 'सुना', saving: 'सेव हो रहा है…', checking: 'जाँच रहे हैं कि सेव हुआ या नहीं…',
    product: 'आइटम', qty: 'मात्रा', amount: 'रकम ₹', unit_price: 'रेट ₹', price_type: 'रेट', sell: 'बिक्री', cost: 'खरीद',
    choose_product: '— आइटम चुनें —', new_item: '+ नया आइटम', remove: 'लाइन हटाएँ', more: 'और…', pack_size: 'प्रति', remember: 'इस आइटम के लिए याद रखें',
    answer_voice: '🎙 जवाब दें', saved: 'सेव हो गया', undo: 'वापस लें', undone: 'वापस ले लिया। स्टॉक पहले जैसा।', undo_failed: 'वापस नहीं हुआ — कुछ नहीं बदला।',
    not_saved: 'सेव नहीं हुआ', not_saved_conn: 'सेव नहीं हुआ — इंटरनेट नहीं। एंट्री रखी है, दोबारा कन्फ़र्म करें।', unknown_outcome: 'पता नहीं चला कि सेव हुआ या नहीं। एंट्री रखी है — दोबारा कन्फ़र्म करना सुरक्षित है।',
    online: 'ऑनलाइन', basic: 'बेसिक मोड', offline: 'ऑफ़लाइन', basic_note: 'AI उपलब्ध नहीं — ऑफ़लाइन समझ से चल रहा है।',
    voice_unsupported: 'इस ब्राउज़र में आवाज़ नहीं चलती — लिखें।', mic_blocked: 'माइक बंद है। ब्राउज़र सेटिंग में चालू करें या लिखें।', no_speech: 'सुनाई नहीं दिया — दोबारा टैप करें।', network_voice: 'आवाज़ के लिए इंटरनेट चाहिए — लिखें।', voice_https: 'आवाज़ के लिए HTTPS चाहिए — लिखें।',
    search: 'खोजें: चीनी, maggi…', all: 'सब', low: 'कम', out: 'ख़त्म', recent: 'नए', add_item: '+ आइटम जोड़ें', name: 'नाम', unit: 'यूनिट', sell_price: 'बिक्री रेट ₹', cost_price: 'खरीद रेट ₹', low_level: 'कम स्टॉक सीमा', category: 'श्रेणी',
    local_hi: 'हिंदी नाम', local_ta: 'तमिल नाम', aliases: 'दूसरे नाम (कॉमा से)', opening: 'शुरुआती स्टॉक', save: 'सेव', recount: 'गिनती', set_to: 'स्टॉक इतना करें', adjust: 'बदलें', history: 'इतिहास', archive: 'आइटम हटाएँ',
    stock_change: 'स्टॉक बदलाव', empty_list: 'कोई आइटम नहीं।', khata_empty: 'अभी कोई एंट्री नहीं।', export_csv: 'CSV निकालें', voice: 'आवाज़', text: 'लिखा', manual: 'हाथ से',
    t_products: 'आइटम', t_value: 'स्टॉक की कीमत', t_low: 'कम स्टॉक', t_out: 'ख़त्म / शून्य से कम', t_today: 'आज (दर्ज)', recent_tx: 'हाल की एंट्री', top_sellers: 'आज सबसे ज़्यादा बिके',
    reorder: 'मँगाने की लिस्ट', share_wa: 'WhatsApp पर भेजें', slow: 'धीरे बिकने वाले (30 दिन)', no_sales: 'कोई बिक्री दर्ज नहीं', slow_items: 'धीरे बिक रहे', cant_tell: 'कह नहीं सकते', insufficient: 'फ़ैसले के लिए रिकॉर्ड काफ़ी नहीं।',
    coverage: '{d} में से {a} दिन के रिकॉर्ड पर आधारित।', days_stock: '~{n} दिन का स्टॉक', money_tied: '{v} फँसा', recount_drop: 'गिनती में स्टॉक कम निकला — बिक्री दर्ज न हुई हो', last_sold: 'आख़िरी बिक्री {d}', never: 'कभी नहीं',
    settings: 'सेटिंग', app_lang: 'ऐप की भाषा', voice_lang: 'आवाज़ की भाषा', speak: 'बोलकर जवाब', autosave: 'साफ़ बोला हो तो अपने आप सेव', shop: 'दुकान का नाम', providers: 'सेवाएँ',
    choose_lang: 'अपनी भाषा चुनें', reorder_msg: '{shop} की ऑर्डर लिस्ट:', mute_hint: 'वापस ले सकते हैं',
    src_said: 'बोला', src_user: 'आपने चुना', src_inferred: 'जाँचें', src_new: 'नया आइटम', src_missing: 'ज़रूरी',
    w_negative_stock: 'स्टॉक शून्य से कम हो जाएगा।', w_no_price: 'बिक्री रेट नहीं है — रकम खाली रहेगी।', need_product: 'आइटम चुनें', need_action: 'क्या हुआ चुनें', need_quantity: 'मात्रा डालें', need_pack_size: 'पैक साइज़ डालें', need_unit: 'यूनिट चुनें', need_price: 'रेट डालें',
    a_sale: 'बेचा', a_purchase: 'आया', a_customer_return: 'ग्राहक वापसी', a_free_in: 'फ्री / स्कीम', a_damaged: 'ख़राब', a_expired: 'एक्सपायर', a_supplier_return: 'सप्लायर को', a_own_use: 'घर के लिए', a_recount: 'गिनती', a_set_price: 'रेट', a_create: 'नया आइटम', a_edit: 'बदला',
    ex: ['आज 20 पैकेट मैगी स्टॉक में ऐड करो', '5 biscuit packet aur 2 tel ke dabbe bech diye', 'कितना अमूल बटर बचा है?', 'Kaunsa stock pichhle mahine se nahi bik raha?'],
    add_offer: '+ "{n}" जोड़ें', err: 'कुछ गड़बड़ हुई। कुछ सेव नहीं हुआ।',
    install_title: 'Stock Saathi इंस्टॉल करें', install_body: 'होम स्क्रीन पर जोड़ें — ऐप की तरह पूरी स्क्रीन में खुलेगा।', install_btn: 'इंस्टॉल', install_later: 'अभी नहीं',
    install_ios: 'शेयर ⬆️ दबाएँ, फिर "Add to Home Screen" चुनें।', install_manual: 'ब्राउज़र मेनू ⋮ खोलें और "Install app" या "Add to Home screen" दबाएँ।',
  },
  ta: {
    tab_bolo: 'பேசு', tab_stock: 'ஸ்டாக்', tab_khata: 'கணக்கு', tab_overview: 'சுருக்கம்',
    tap_speak: 'தட்டி பேசுங்கள்', listening: 'கேட்கிறேன்… நிறுத்த தட்டவும்', thinking: 'புரிந்துகொள்கிறேன்…', type_here: 'அல்லது எழுதுங்கள்: ரெண்டு Maggi vitten', send: 'அனுப்பு',
    try_saying: 'இப்படி சொல்லுங்கள்', today_sales: 'இன்றைய விற்பனை', low_items: 'குறைவு / தீர்ந்தது', last_entry: 'கடைசி பதிவு', none: 'இன்னும் இல்லை',
    confirm: '✓ சேமி', cancel: 'ரத்து', check_entry: 'பதிவைச் சரிபார்', heard: 'கேட்டது', saving: 'சேமிக்கிறது…', checking: 'சேமிக்கப்பட்டதா என சரிபார்க்கிறது…',
    product: 'பொருள்', qty: 'அளவு', amount: 'தொகை ₹', unit_price: 'விலை ₹', price_type: 'விலை', sell: 'விற்பனை', cost: 'வாங்கும்',
    choose_product: '— பொருளைத் தேர்வு செய் —', new_item: '+ புதிய பொருள்', remove: 'நீக்கு', more: 'மேலும்…', pack_size: 'ஒன்றுக்கு', remember: 'இந்த பொருளுக்கு நினைவில் வை',
    answer_voice: '🎙 பதில்', saved: 'சேமிக்கப்பட்டது', undo: 'திரும்பப் பெறு', undone: 'திரும்பப் பெறப்பட்டது. ஸ்டாக் மீட்கப்பட்டது.', undo_failed: 'திரும்பப் பெற முடியவில்லை — எதுவும் மாறவில்லை.',
    not_saved: 'சேமிக்கவில்லை', not_saved_conn: 'சேமிக்கவில்லை — இணைப்பு இல்லை. பதிவு வைக்கப்பட்டுள்ளது; மீண்டும் உறுதி செய்யுங்கள்.', unknown_outcome: 'சேமிக்கப்பட்டதா என உறுதியாகத் தெரியவில்லை. மீண்டும் உறுதி செய்வது பாதுகாப்பானது.',
    online: 'ஆன்லைன்', basic: 'அடிப்படை முறை', offline: 'ஆஃப்லைன்', basic_note: 'AI கிடைக்கவில்லை — ஆஃப்லைன் புரிதல் பயன்படுகிறது.',
    voice_unsupported: 'இந்த உலாவியில் குரல் இல்லை — எழுதுங்கள்.', mic_blocked: 'மைக் தடுக்கப்பட்டுள்ளது. அனுமதிக்கவும் அல்லது எழுதவும்.', no_speech: 'கேட்கவில்லை — மீண்டும் தட்டவும்.', network_voice: 'குரலுக்கு இணையம் தேவை — எழுதுங்கள்.', voice_https: 'குரலுக்கு HTTPS தேவை — எழுதுங்கள்.',
    search: 'தேடு: சர்க்கரை, maggi…', all: 'எல்லாம்', low: 'குறைவு', out: 'தீர்ந்தது', recent: 'புதியவை', add_item: '+ பொருள் சேர்', name: 'பெயர்', unit: 'அளவு', sell_price: 'விற்பனை விலை ₹', cost_price: 'வாங்கும் விலை ₹', low_level: 'குறைந்த ஸ்டாக் அளவு', category: 'வகை',
    local_hi: 'இந்தி பெயர்', local_ta: 'தமிழ் பெயர்', aliases: 'மற்ற பெயர்கள் (கமா)', opening: 'தொடக்க ஸ்டாக்', save: 'சேமி', recount: 'எண்ணிக்கை', set_to: 'ஸ்டாக் இவ்வளவு', adjust: 'மாற்று', history: 'வரலாறு', archive: 'பொருளை நீக்கு',
    stock_change: 'ஸ்டாக் மாற்றம்', empty_list: 'பொருள் இல்லை.', khata_empty: 'இன்னும் பதிவு இல்லை.', export_csv: 'CSV ஏற்றுமதி', voice: 'குரல்', text: 'எழுத்து', manual: 'கைமுறை',
    t_products: 'பொருட்கள்', t_value: 'ஸ்டாக் மதிப்பு', t_low: 'குறைந்த ஸ்டாக்', t_out: 'தீர்ந்தது', t_today: 'இன்று (பதிவு)', recent_tx: 'சமீபத்திய பதிவுகள்', top_sellers: 'இன்று அதிகம் விற்றவை',
    reorder: 'வாங்க வேண்டியவை', share_wa: 'WhatsApp-ல் பகிர்', slow: 'மெதுவாக விற்பவை (30 நாள்)', no_sales: 'விற்பனை பதிவு இல்லை', slow_items: 'மெதுவாக', cant_tell: 'சொல்ல முடியாது', insufficient: 'முடிவு செய்ய பதிவுகள் போதாது.',
    coverage: '{d} நாளில் {a} நாள் பதிவுகளின் அடிப்படையில்.', days_stock: '~{n} நாள் ஸ்டாக்', money_tied: '{v} முடங்கியது', recount_drop: 'எண்ணிக்கையில் ஸ்டாக் குறைந்தது — விற்பனை பதிவாகாமல் இருக்கலாம்', last_sold: 'கடைசி விற்பனை {d}', never: 'இல்லை',
    settings: 'அமைப்புகள்', app_lang: 'செயலி மொழி', voice_lang: 'குரல் மொழி', speak: 'குரல் பதில்', autosave: 'தெளிவாக சொன்னால் தானாக சேமி', shop: 'கடை பெயர்', providers: 'சேவைகள்',
    choose_lang: 'உங்கள் மொழியைத் தேர்ந்தெடுங்கள்', reorder_msg: '{shop} ஆர்டர் பட்டியல்:', mute_hint: 'திரும்பப் பெறலாம்',
    src_said: 'சொன்னது', src_user: 'நீங்கள்', src_inferred: 'சரிபார்', src_new: 'புதியது', src_missing: 'தேவை',
    w_negative_stock: 'ஸ்டாக் பூஜ்யத்துக்கு கீழ் போகும்.', w_no_price: 'விற்பனை விலை இல்லை — தொகை காலியாக இருக்கும்.', need_product: 'பொருளைத் தேர்வு செய்', need_action: 'என்ன ஆனது என தேர்வு செய்', need_quantity: 'அளவை உள்ளிடு', need_pack_size: 'பேக் அளவை உள்ளிடு', need_unit: 'அளவு வகையைத் தேர்வு செய்', need_price: 'விலையை உள்ளிடு',
    a_sale: 'விற்றது', a_purchase: 'வந்தது', a_customer_return: 'வாடிக்கையாளர் திருப்பல்', a_free_in: 'இலவசம்', a_damaged: 'சேதம்', a_expired: 'காலாவதி', a_supplier_return: 'சப்ளையருக்கு', a_own_use: 'சொந்த உபயோகம்', a_recount: 'எண்ணிக்கை', a_set_price: 'விலை', a_create: 'புதிய பொருள்', a_edit: 'மாற்றம்',
    ex: ['ரெண்டு Maggi vitten', 'பத்து கிலோ சர்க்கரை வந்தது', 'அரிசி எவ்வளவு இருக்கு?', 'எது கம்மியா இருக்கு?'],
    add_offer: '+ "{n}" சேர்', err: 'ஏதோ தவறு. எதுவும் சேமிக்கவில்லை.',
    install_title: 'Stock Saathi நிறுவுக', install_body: 'முகப்புத் திரையில் சேர்க்கவும் — செயலி போல முழுத் திரையில் திறக்கும்.', install_btn: 'நிறுவு', install_later: 'இப்போது வேண்டாம்',
    install_ios: 'Share ⬆️ தட்டி, "Add to Home Screen" தேர்வு செய்யவும்.', install_manual: 'உலாவி மெனு ⋮ திறந்து "Install app" அல்லது "Add to Home screen" தட்டவும்.',
  },
};
const UNIT_L = {
  en: { piece: 'pc', packet: 'packet', kg: 'kg', g: 'g', l: 'L', ml: 'ml', dozen: 'dozen', bottle: 'bottle', box: 'box', carton: 'carton', bag: 'bag' },
  hi: { piece: 'पीस', packet: 'पैकेट', kg: 'किलो', g: 'ग्राम', l: 'लीटर', ml: 'एमएल', dozen: 'दर्जन', bottle: 'बोतल', box: 'डिब्बा', carton: 'पेटी', bag: 'बोरी' },
  ta: { piece: 'பீஸ்', packet: 'பாக்கெட்', kg: 'கிலோ', g: 'கிராம்', l: 'லிட்டர்', ml: 'மி.லி', dozen: 'டஜன்', bottle: 'பாட்டில்', box: 'டப்பா', carton: 'பெட்டி', bag: 'மூட்டை' },
};
const UNITS = Object.keys(UNIT_L.en);
const VOICE_LOCALES = { 'en-IN': 'English (India)', 'hi-IN': 'हिन्दी', 'ta-IN': 'தமிழ்', 'mr-IN': 'मराठी (beta)', 'bn-IN': 'বাংলা (beta)', 'te-IN': 'తెలుగు (beta)', 'kn-IN': 'ಕನ್ನಡ (beta)', 'gu-IN': 'ગુજરાતી (beta)', 'ml-IN': 'മലയാളം (beta)' };
const DEFAULT_VOICE = { en: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };

// ═══════════════ State ═══════════════
const S = {
  set: load('ss_settings', { lang: null, voice: null, speak: true, autosave: false, shop: '' }),
  tab: (location.hash.replace('#/', '') || 'bolo').split('?')[0],
  draft: load('ss_draft', null),
  feed: load('ss_feed', []),
  products: [],
  health: null,
  conn: 'ok',
  stockQ: '',
  stockFilter: 'all',
  listening: false,
  busy: false,
  saving: false,
  device: load('ss_device', null) || (() => {
    const id = uuid();
    save('ss_device', id);
    return id;
  })(),
};
const L = () => S.set.lang || 'en';
const T = (k, vars = {}) => {
  const s = STR[L()][k] ?? STR.en[k] ?? k;
  return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (_, x) => vars[x] ?? '') : s;
};
const U = (u) => UNIT_L[L()][u] || UNIT_L.en[u] || u || '';
const pname = (p) => (p ? (L() !== 'en' && p.local_names?.[L()]) || p.name : '');
const persistDraft = () => save('ss_draft', S.draft);
const persistFeed = () => save('ss_feed', S.feed.slice(-50));

// ═══════════════ API ═══════════════
async function api(method, url, body, { timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': S.device },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    setConn(S.conn === 'off' ? 'ok' : S.conn);
    if (!res.ok) throw Object.assign(new Error(data.error?.message || T('err')), { code: data.error?.code, status: res.status, details: data.error?.details });
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(new Error(T('unknown_outcome')), { offline: true, timeout: true });
    if (e instanceof TypeError) {
      setConn('off');
      throw Object.assign(new Error(T('not_saved_conn')), { offline: true });
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function setConn(state) {
  S.conn = state;
  const el = $('#status');
  const degraded = S.health && S.health.providers.nlu.state !== 'ok';
  if (state === 'off') Object.assign(el, { className: 'status err', textContent: `⚪ ${T('offline')}` });
  else if (degraded) Object.assign(el, { className: 'status warn', textContent: `🟡 ${T('basic')}`, title: T('basic_note') });
  else Object.assign(el, { className: 'status ok', textContent: `🟢 ${T('online')}` });
}

async function pollHealth() {
  if (document.hidden) return;
  try {
    S.health = await api('GET', '/api/health', null, { timeout: 8000 });
    setConn('ok');
  } catch {
    setConn('off');
  }
}

async function loadProducts() {
  try {
    S.products = (await api('GET', '/api/products')).products;
    const n = S.products.filter((p) => p.state !== 'ok').length;
    const b = $('#stockBadge');
    b.textContent = n;
    b.classList.toggle('hidden', !n);
  } catch {
    /* keep last list */
  }
}

// ═══════════════ Speech (browser STT + TTS) ═══════════════
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
const voiceLocale = () => S.set.voice || DEFAULT_VOICE[L()];

function startListening(mode = 'command') {
  if (S.listening) return stopListening();
  if (!SR) return toast(window.isSecureContext ? T('voice_unsupported') : T('voice_https'), 'warn');
  stopSpeaking();
  let alts = null;
  rec = new SR();
  rec.lang = voiceLocale();
  rec.interimResults = true;
  rec.maxAlternatives = 5;
  rec.continuous = false;
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) alts = [...r].map((a) => ({ text: a.transcript.trim(), confidence: a.confidence || null })).filter((a) => a.text);
      else interim += r[0].transcript;
    }
    setLive(interim || alts?.[0]?.text || '');
  };
  rec.onerror = (e) => {
    const map = { 'not-allowed': 'mic_blocked', 'service-not-allowed': 'mic_blocked', 'no-speech': 'no_speech', network: 'network_voice', 'audio-capture': 'mic_blocked' };
    if (map[e.error]) toast(T(map[e.error]), 'warn');
  };
  rec.onend = () => {
    S.listening = false;
    renderMic();
    setLive('');
    if (alts?.length) mode === 'answer' ? answerDraft({ text: alts[0].text }) : sendCommand(alts, 'voice');
  };
  try {
    rec.start();
    S.listening = true;
    S.listenMode = mode;
    navigator.vibrate?.(30);
    renderMic();
  } catch {
    toast(T('voice_unsupported'), 'warn');
  }
}
function stopListening() {
  try {
    rec?.stop();
  } catch {
    /* already stopped */
  }
}
function setLive(text) {
  const el = $('#live');
  if (el) el.textContent = text || (S.busy ? T('thinking') : '');
}

let voices = [];
if ('speechSynthesis' in window) {
  const loadVoices = () => (voices = speechSynthesis.getVoices());
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}
function speak(text) {
  if (!S.set.speak || !text || !('speechSynthesis' in window)) return;
  const want = DEFAULT_VOICE[L()];
  const voice = voices.find((v) => v.lang === want) || voices.find((v) => v.lang?.startsWith(want.slice(0, 2)));
  if (!voice && L() !== 'en') return; // no voice for this language → stay silent; the screen shows everything
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/₹/g, ' rupees ').slice(0, 400));
  u.lang = voice?.lang || want;
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}
function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

// ═══════════════ Feed & toast ═══════════════
function addFeed(who, text, extra = {}) {
  S.feed.push({ who, text, at: Date.now(), ...extra });
  persistFeed();
  if (S.tab === 'bolo') renderView();
}

let toastTimer;
function toast(text, kind = 'ok', action = null) {
  const el = $('#toast');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span class="t">${esc(text)}</span>${action ? `<button id="toastAct">${esc(action.label)}</button>` : ''}`;
  if (action) $('#toastAct').onclick = () => {
    el.classList.add('hidden');
    action.run();
  };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), action ? 8000 : 5000);
}

// ═══════════════ Commands & drafts ═══════════════
async function sendCommand(alternatives, source = 'text') {
  const text = alternatives[0]?.text?.trim();
  if (!text) return;
  if (S.draft && S.draft.status !== 'cancelled') {
    // A new command while a draft is open: keep the draft unless the user discards it.
    if (!confirm(`${T('check_entry')}: "${S.draft.transcript}" — discard and continue?`)) return openDraftSheet();
    S.draft = null;
    persistDraft();
  }
  addFeed('you', text);
  S.busy = true;
  renderMic();
  setLive('');
  try {
    const r = await api('POST', '/api/commands', { alternatives, lang: L() });
    if (r.degraded) setConn('ok');
    for (const a of r.answers) addFeed('app', a.text, { answer: a });
    if (r.draft) {
      r.draft.source = source;
      S.draft = r.draft;
      persistDraft();
      const allSaid = r.draft.status === 'ready' && r.draft.lines.every((l) => l.product_source === 'said' && l.action_source === 'said' && ['said', undefined].includes(l.quantity_source) && !l.warnings.length && l.price_source !== 'inferred');
      if (S.set.autosave && allSaid) await commitDraft();
      else openDraftSheet();
    }
    speak(r.reply);
  } catch (e) {
    addFeed('app', e.message, { kind: 'err' });
  } finally {
    S.busy = false;
    renderMic();
    setLive('');
  }
}

async function answerDraft(answer) {
  if (!S.draft) return;
  try {
    const { draft } = await api('POST', '/api/drafts/answer', { draft: S.draft, answer });
    draft.source = S.draft.source;
    S.draft = draft;
    persistDraft();
    if (draft.status === 'cancelled') {
      closeDraft();
      addFeed('app', draft.reply);
    } else openDraftSheet();
    speak(draft.reply);
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function editLine(line_key, patch) {
  try {
    const { draft } = await api('POST', '/api/drafts/edit', { draft: S.draft, line_key, patch });
    draft.source = S.draft.source;
    draft.request_id = S.draft.request_id;
    S.draft = draft;
    persistDraft();
    if (!draft.lines.length) closeDraft();
    else openDraftSheet();
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function commitDraft() {
  const d = S.draft;
  if (!d || S.saving) return;
  d.request_id ||= uuid(); // same id on every retry → the server never saves twice
  persistDraft();
  S.saving = true;
  openDraftSheet();
  try {
    const r = await api('POST', '/api/drafts/commit', { draft: d, client_request_id: d.request_id, source: d.source || 'voice' });
    onSaved(r);
  } catch (e) {
    if (e.offline) {
      // Outcome unknown or no connection: ask the server before saying anything.
      try {
        toast(T('checking'), 'warn');
        const s = await api('GET', `/api/requests/${encodeURIComponent(d.request_id)}?lang=${L()}`, null, { timeout: 8000 });
        if (s.saved) return onSaved(s);
        notSaved(T('not_saved_conn'));
      } catch {
        notSaved(e.timeout ? T('unknown_outcome') : T('not_saved_conn'));
      }
    } else if (e.code === 'draft_incomplete' && e.details?.draft) {
      S.draft = { ...e.details.draft, source: d.source, request_id: d.request_id };
      persistDraft();
      notSaved(e.message);
    } else notSaved(`${T('not_saved')}: ${e.message}`);
  } finally {
    S.saving = false;
    if (S.draft) openDraftSheet();
  }
}

function onSaved(r) {
  if (!r?.batch?.id || !Array.isArray(r.transactions)) return notSaved(T('unknown_outcome'));
  closeDraft();
  const text = [r.reply.text, ...r.reply.alerts].join(' ');
  addFeed('app', text, { kind: r.reply.alerts.length ? 'warn' : 'ok', batch: r.batch.id });
  toast(`✓ ${r.reply.text}`, 'ok', { label: T('undo'), run: () => undoBatch(r.batch.id) });
  navigator.vibrate?.(60);
  speak(text);
  loadProducts();
  if (S.tab !== 'bolo') renderView();
}

function notSaved(msg) {
  toast(`✕ ${msg}`, 'err');
  speak(T('not_saved'));
}

async function undoBatch(id) {
  try {
    await api('POST', `/api/batches/${encodeURIComponent(id)}/undo`, {});
    toast(T('undone'), 'ok');
    addFeed('app', T('undone'), { kind: 'ok' });
    loadProducts();
    renderView();
  } catch (e) {
    toast(`${T('undo_failed')} ${e.message}`, 'err');
  }
}

function closeDraft() {
  S.draft = null;
  persistDraft();
  closeOverlay();
}

// ═══════════════ Overlay sheets ═══════════════
function openSheet(html, { onClose } = {}) {
  $('#overlay').innerHTML = `<div class="backdrop" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  S.onSheetClose = onClose || null;
  history.pushState({ sheet: true }, '');
}
function closeOverlay() {
  $('#overlay').innerHTML = '';
  S.onSheetClose = null;
}
window.addEventListener('popstate', () => {
  if ($('#overlay').innerHTML) closeOverlay();
});

function srcBadge(src, extra = '') {
  return src ? `<span class="src ${esc(src)}">${esc(T(`src_${src}`))}${extra ? ` · ${esc(extra)}` : ''}</span>` : '';
}

function lineHtml(l) {
  const main = ['sale', 'purchase', 'damaged', 'recount'];
  const more = ['customer_return', 'free_in', 'expired', 'supplier_return', 'own_use', 'set_price'];
  const unit = l.product?.unit || l.new_product?.unit;
  const prodName = l.product ? pname(l.product) : l.new_product ? l.new_product.name : '';
  const heard = l.product_heard && l.product_source !== 'said' ? `"${l.product_heard}"` : '';
  const options = S.products
    .map((p) => `<option value="${p.id}" ${p.id === l.product_id ? 'selected' : ''}>${esc(pname(p))}</option>`)
    .join('');
  const qtyField = l.action === 'set_price'
    ? ''
    : `<div class="row"><label>${T('qty')}</label>
        <div class="stepper">
          <button data-act="qty-step" data-key="${l.key}" data-d="-1" aria-label="minus">−</button>
          <input type="number" inputmode="decimal" min="0" step="any" value="${l.quantity ?? ''}" data-act="qty-input" data-key="${l.key}" aria-label="${T('qty')}">
          <button data-act="qty-step" data-key="${l.key}" data-d="1" aria-label="plus">+</button>
        </div>
        <span>${esc(U(unit))}</span> ${srcBadge(l.quantity_source)}
      </div>
      ${l.conversion ? `<div class="small muted">${fmt(l.conversion.from_qty)} ${esc(U(l.conversion.from_unit))} → ${fmt(l.quantity)} ${esc(U(unit))}</div>` : ''}
      ${l.needs_pack ? `<div class="row"><label>1 ${esc(U(l.needs_pack.unit))} =</label><input class="field" type="number" inputmode="decimal" min="0" step="any" data-act="pack-input" data-key="${l.key}" placeholder="?"> <span>${esc(U(l.needs_pack.product_unit))}</span></div>
        <label class="small"><input type="checkbox" data-act="remember" data-key="${l.key}" ${l.remember_pack !== false ? 'checked' : ''}> ${T('remember')}</label>` : ''}`;
  const priceField = l.action === 'set_price'
    ? `<div class="row"><label>${T('unit_price')}</label><input class="field" type="number" inputmode="decimal" min="0" step="any" value="${l.unit_price ?? ''}" data-act="unit-price" data-key="${l.key}">
        <select class="field" data-act="price-type" data-key="${l.key}"><option value="sell" ${l.price_type !== 'cost' ? 'selected' : ''}>${T('sell')}</option><option value="cost" ${l.price_type === 'cost' ? 'selected' : ''}>${T('cost')}</option></select> ${srcBadge(l.price_source)}</div>`
    : l.action && !['recount', 'free_in'].includes(l.action)
      ? `<div class="row"><label>${T('amount')}</label><input class="field" type="number" inputmode="decimal" min="0" step="any" value="${l.amount ?? ''}" data-act="amount" data-key="${l.key}"> ${srcBadge(l.price_source)}</div>`
      : '';
  const preview = l.qty_after != null && l.action !== 'set_price' ? `<div class="preview">${T('stock_change')}: ${fmt(l.qty_before)} → ${fmt(l.qty_after)} ${esc(U(unit))}</div>` : '';
  const warnings = (l.warnings || []).map((w) => `<div class="warning">⚠ ${esc(T(`w_${w}`))}</div>`).join('') + (l.missing || []).map((m) => `<div class="warning err">● ${esc(T(`need_${m}`))}</div>`).join('');
  return `<div class="line ${l.complete ? '' : 'incomplete'}">
    <div class="chips" role="group" aria-label="action">
      ${main.map((a) => `<button class="chip" data-act="set-action" data-key="${l.key}" data-v="${a}" aria-pressed="${l.action === a}">${T(`a_${a}`)}</button>`).join('')}
      <select class="chip" data-act="set-action-more" data-key="${l.key}" aria-label="${T('more')}">
        <option value="">${more.includes(l.action) ? T(`a_${l.action}`) : T('more')}</option>
        ${more.map((a) => `<option value="${a}">${T(`a_${a}`)}</option>`).join('')}
      </select>
      ${l.action_source === 'inferred' ? srcBadge('inferred') : ''}
    </div>
    <div class="row"><label>${T('product')}</label>
      <select class="field" data-act="set-product" data-key="${l.key}">
        ${!l.product_id && !l.new_product ? `<option value="">${T('choose_product')}</option>` : ''}
        ${l.new_product ? `<option value="" selected>${esc(l.new_product.name)} (${T('src_new')})</option>` : ''}
        ${options}
        <option value="new">${T('new_item')}${l.product_heard ? `: ${esc(l.product_heard)}` : ''}</option>
      </select>
      ${srcBadge(l.product_source, heard)}
    </div>
    ${l.new_product && !l.new_product.unit ? `<div class="chips">${['packet', 'piece', 'kg', 'l', 'dozen', 'bottle', 'box'].map((u) => `<button class="chip" data-act="answer" data-key="${l.key}" data-field="unit" data-v="${u}">${esc(U(u))}</button>`).join('')}</div>` : ''}
    ${qtyField}${priceField}${preview}${warnings}
    <div class="row"><button class="btn danger remove" data-act="remove-line" data-key="${l.key}">${T('remove')}</button></div>
  </div>`;
}

function openDraftSheet() {
  const d = S.draft;
  if (!d) return;
  const q = d.question;
  const ready = d.status === 'ready';
  const html = `
    <div class="sheet-head"><h3>${T('check_entry')}</h3><button class="icon-btn" data-act="discard" aria-label="${T('cancel')}">✕</button></div>
    <p class="heard">${T('heard')}: "${esc(d.transcript)}"</p>
    ${q ? `<div class="question"><p>${esc(q.text)}</p><div class="chips">
        ${q.options.map((o) => `<button class="chip" data-act="answer" data-key="${q.line_key}" data-field="${q.field}" data-v="${esc(o.value)}">${esc(o.label)}</button>`).join('')}
        ${SR ? `<button class="chip" data-act="answer-voice">${T('answer_voice')}</button>` : ''}
      </div></div>` : ''}
    ${d.lines.map(lineHtml).join('')}
    <div class="sheet-foot">
      <button class="btn" data-act="discard">${T('cancel')}</button>
      <button class="btn primary" data-act="commit" ${ready && !S.saving ? '' : 'disabled'}>${S.saving ? T('saving') : T('confirm')}</button>
    </div>`;
  if ($('#overlay .sheet[data-kind="draft"]')) $('#overlay .sheet').innerHTML = html;
  else {
    openSheet(html);
    $('#overlay .sheet').dataset.kind = 'draft';
  }
}

// ═══════════════ Views ═══════════════
// Drawn icons (emoji render small/dark and differ per phone); they take the button's text colour.
const MIC_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';
const STOP_SVG = '<svg viewBox="0 0 24 24" width=".8em" height=".8em" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>';
function micHtml(fab = false) {
  const cls = !SR ? 'unavailable' : S.listening ? 'listening' : S.busy ? 'busy' : '';
  const label = S.listening ? T('listening') : S.busy ? T('thinking') : T('tap_speak');
  const icon = S.listening ? STOP_SVG : MIC_SVG;
  if (fab) return `<button id="mic" class="mic mic-fab ${cls}" data-act="mic" aria-label="${esc(label)}">${icon}</button>`;
  // Bolo: big centred mic with its label underneath (one button = one big tap target)
  return `<button id="mic" class="mic-big ${cls}" data-act="mic" aria-label="${esc(label)}"><span class="mic mic-circle ${cls}" aria-hidden="true">${icon}</span><span class="mic-label">${esc(label)}</span></button>`;
}
function renderMic() {
  const m = $('#mic');
  if (m) m.outerHTML = micHtml(S.tab !== 'bolo');
}

async function renderBolo(v) {
  const today = S.overview?.today;
  const last = S.feed.filter((f) => f.batch).slice(-1)[0];
  v.innerHTML = `
    <div class="strip">
      <button data-act="go" data-v="overview"><span class="small muted">${T('today_sales')}</span><b>${today ? inr(today.sales) : '…'}</b></button>
      <button data-act="go" data-v="stock" data-filter="low"><span class="small muted">${T('low_items')}</span><b>${S.overview ? S.overview.low + S.overview.out + S.overview.negative : '…'}</b></button>
      <button data-act="go" data-v="khata"><span class="small muted">${T('last_entry')}</span><b class="small">${last ? esc(last.text.slice(0, 28)) : T('none')}</b></button>
    </div>
    ${S.feed.length ? '' : `<h2>${T('try_saying')}</h2><div class="examples">${T('ex').map((e) => `<button class="chip" data-act="example" data-v="${esc(e)}">${esc(e)}</button>`).join('')}</div>`}
    <div class="feed">${S.feed
      .slice(-30)
      .map((f) => {
        const a = f.answer;
        const extra = a?.offer_add ? `<div class="chips"><button class="chip" data-act="add-item" data-v="${esc(a.offer_add)}">${esc(T('add_offer', { n: a.offer_add }))}</button>${(a.suggestions || []).map((s) => `<button class="chip" data-act="example" data-v="${esc(s.name)} kitna hai">${esc(s.name)}</button>`).join('')}</div>` : '';
        const undo = f.batch ? `<div class="chips"><button class="chip" data-act="undo" data-v="${esc(f.batch)}">${T('undo')}</button></div>` : '';
        return `<div class="msg ${f.who} ${f.kind || ''}">${esc(f.text)}${extra}${undo}</div>`;
      })
      .join('')}</div>
    <div class="dock">
      <div id="live" class="live muted" aria-live="polite"></div>
      <div class="dock-mic">${micHtml()}</div>
      <form class="dock-type" data-act="text-form"><input id="textCmd" enterkeyhint="send" autocomplete="off" placeholder="${esc(T('type_here'))}" aria-label="${esc(T('type_here'))}"><button class="btn" type="submit">${T('send')}</button></form>
    </div>`;
  window.scrollTo(0, document.body.scrollHeight);
  if (!S.overview) refreshOverview();
}

async function refreshOverview() {
  try {
    S.overview = await api('GET', '/api/overview');
    if (S.tab === 'bolo' || S.tab === 'overview') renderView();
  } catch {
    /* offline */
  }
}

async function renderStock(v) {
  v.innerHTML = `
    <div class="search"><input id="stockQ" type="search" value="${esc(S.stockQ)}" placeholder="${esc(T('search'))}" aria-label="${esc(T('search'))}"><button class="btn primary" data-act="add-item">${T('add_item')}</button></div>
    <div class="chips" style="margin-bottom:8px">${['all', 'low', 'out', 'recent'].map((f) => `<button class="chip" data-act="stock-filter" data-v="${f}" aria-pressed="${S.stockFilter === f}">${T(f)}</button>`).join('')}</div>
    <ul class="list" id="stockList"><li class="muted">…</li></ul>
    ${micHtml(true)}`;
  $('#stockQ').addEventListener('input', debounce((e) => {
    S.stockQ = e.target.value;
    fillStock();
  }, 200));
  fillStock();
}
async function fillStock() {
  try {
    const { products } = await api('GET', `/api/products?q=${encodeURIComponent(S.stockQ)}&filter=${S.stockFilter}`);
    const el = $('#stockList');
    if (!el) return;
    el.innerHTML = products.length
      ? products
        .map((p) => `<li><button class="item ${p.state}" data-act="open-product" data-v="${p.id}">
            <span class="name"><b>${esc(pname(p))}</b><span class="small muted">${esc(L() === 'en' ? Object.values(p.local_names || {}).join(' · ') : p.name)}${p.sell_price != null ? ` · ${inr(p.sell_price)}` : ''}</span></span>
            <span class="qty">${fmt(p.quantity)} <span class="small">${esc(U(p.unit))}</span><small class="state-${p.state}">${p.state === 'ok' ? '' : p.state === 'low' ? '⚠ ' + T('low') : '⛔ ' + T('out')}</small></span>
          </button></li>`)
        .join('')
      : `<li class="muted">${T('empty_list')}</li>`;
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function openProduct(id) {
  try {
    const { product: p, history } = await api('GET', `/api/products/${id}`);
    openSheet(`
      <div class="sheet-head"><h3>${esc(pname(p))}</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>
      <p class="preview">${fmt(p.quantity)} ${esc(U(p.unit))}</p>
      <div class="card"><b>${T('recount')}</b>
        <div class="row"><label>${T('set_to')}</label><input id="recountQty" class="field" type="number" inputmode="decimal" min="0" step="any" value="${fmt(p.quantity)}"><button class="btn primary" data-act="do-adjust" data-v="${p.id}" data-kind="recount">${T('save')}</button></div>
      </div>
      <div class="card"><b>${T('adjust')}</b>
        <div class="row"><select id="adjAction" class="field">${['purchase', 'sale', 'damaged', 'expired', 'own_use', 'customer_return', 'supplier_return'].map((a) => `<option value="${a}">${T(`a_${a}`)}</option>`).join('')}</select>
        <input id="adjQty" class="field" type="number" inputmode="decimal" min="0" step="any" placeholder="${T('qty')}"><button class="btn primary" data-act="do-adjust" data-v="${p.id}" data-kind="adjust">${T('save')}</button></div>
      </div>
      <form class="card form" data-act="edit-product" data-v="${p.id}">
        <label>${T('sell_price')}</label><input class="field" name="sell_price" type="number" inputmode="decimal" step="any" value="${p.sell_price ?? ''}">
        <label>${T('cost_price')}</label><input class="field" name="cost_price" type="number" inputmode="decimal" step="any" value="${p.cost_price ?? ''}">
        <label>${T('low_level')}</label><input class="field" name="low_stock" type="number" inputmode="decimal" step="any" value="${p.low_stock}">
        <label>${T('local_hi')}</label><input class="field" name="hi" value="${esc(p.local_names.hi || '')}">
        <label>${T('local_ta')}</label><input class="field" name="ta" value="${esc(p.local_names.ta || '')}">
        <label>${T('aliases')}</label><input class="field" name="aliases" value="${esc(p.aliases.join(', '))}">
        <label>${T('category')}</label><input class="field" name="category" value="${esc(p.category || '')}">
        <div class="row"><button class="btn primary block" type="submit">${T('save')}</button></div>
      </form>
      <h2>${T('history')}</h2>
      ${history.map(txHtml).join('') || `<p class="muted">${T('khata_empty')}</p>`}
      <div class="row"><button class="btn danger block" data-act="archive" data-v="${p.id}">${T('archive')}</button></div>`);
  } catch (e) {
    toast(e.message, 'err');
  }
}

function openAddItem(name = '') {
  openSheet(`
    <div class="sheet-head"><h3>${T('add_item')}</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>
    <form class="form" data-act="create-product">
      <label>${T('name')}</label><input class="field" name="name" required maxlength="80" value="${esc(name)}">
      <label>${T('unit')}</label><select class="field" name="unit" required><option value="">—</option>${UNITS.map((u) => `<option value="${u}">${esc(U(u))}</option>`).join('')}</select>
      <label>${T('opening')}</label><input class="field" name="quantity" type="number" inputmode="decimal" min="0" step="any" value="0">
      <label>${T('sell_price')}</label><input class="field" name="sell_price" type="number" inputmode="decimal" min="0" step="any">
      <label>${T('cost_price')}</label><input class="field" name="cost_price" type="number" inputmode="decimal" min="0" step="any">
      <label>${T('low_level')}</label><input class="field" name="low_stock" type="number" inputmode="decimal" min="0" step="any" value="5">
      <label>${T('local_hi')}</label><input class="field" name="hi">
      <label>${T('local_ta')}</label><input class="field" name="ta">
      <div class="sheet-foot"><button class="btn" type="button" data-act="close-sheet">${T('cancel')}</button><button class="btn primary" type="submit">${T('save')}</button></div>
    </form>`);
}

const ICON = { sale: '🛒', purchase: '📥', customer_return: '↩️', free_in: '🎁', damaged: '💔', expired: '⌛', supplier_return: '📤', own_use: '🏠', recount: '🔢', set_price: '🏷', create: '✨' };
function txHtml(t) {
  const amt = t.amount != null && !['recount', 'create'].includes(t.action) ? ` · ${inr(t.amount)}` : '';
  const change = t.action === 'set_price' ? `${inr(t.meta?.before)} → ${inr(t.unit_price)}` : t.action === 'create' ? '' : `${t.qty_delta > 0 ? '+' : ''}${fmt(t.qty_delta)} · ${fmt(t.qty_before)} → ${fmt(t.qty_after)}`;
  const time = new Date(t.created_at).toLocaleTimeString(L() === 'en' ? 'en-IN' : `${L()}-IN`, { hour: '2-digit', minute: '2-digit' });
  return `<div class="tx ${t.undone_at ? 'undone' : ''}"><span aria-hidden="true">${ICON[t.action] || '•'}</span>
    <div class="main"><b>${esc(T(`a_${t.action}`))} · ${esc(t.product_name)}</b> <span class="small">${esc(change)}${esc(amt)}</span>
      ${t.raw_text ? `<div class="said">“${esc(t.raw_text)}”</div>` : ''}<div class="small muted">${time} · ${esc(T(t.source || 'voice'))}</div></div></div>`;
}

async function renderKhata(v) {
  v.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">${T('tab_khata')}</h2><a class="btn" href="/api/transactions?format=csv&limit=500">${T('export_csv')}</a></div><div id="khataList" class="muted">…</div>${micHtml(true)}`;
  try {
    const { transactions } = await api('GET', '/api/transactions?limit=150');
    const el = $('#khataList');
    if (!el) return;
    if (!transactions.length) return (el.innerHTML = `<p>${T('khata_empty')}</p>`);
    const dayOf = (iso) => new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 10);
    let html = '';
    let lastDay = '';
    const shownUndo = new Set();
    for (const t of transactions) {
      const d = dayOf(t.created_at);
      if (d !== lastDay) {
        html += `<div class="day">${new Date(d).toLocaleDateString(L() === 'en' ? 'en-IN' : `${L()}-IN`, { weekday: 'short', day: 'numeric', month: 'short' })}</div>`;
        lastDay = d;
      }
      html += txHtml(t);
      if (!t.undone_at && !shownUndo.has(t.batch_id) && t.source !== 'manual' || (!t.undone_at && !shownUndo.has(t.batch_id) && t.source === 'manual' && t.action !== 'create')) {
        shownUndo.add(t.batch_id);
        html += `<div class="row"><button class="chip" data-act="undo" data-v="${esc(t.batch_id)}">${T('undo')}</button></div>`;
      }
    }
    el.className = '';
    el.innerHTML = html;
  } catch (e) {
    toast(e.message, 'err');
  }
}

async function renderOverview(v) {
  v.innerHTML = `<p class="muted">…</p>${micHtml(true)}`;
  await refreshOverviewData();
  const o = S.overview;
  if (!o || S.tab !== 'overview') return;
  const maxTop = Math.max(1, ...o.today.top.map((x) => x.amount || x.qty));
  const s = o.slow;
  const shop = S.set.shop || 'Stock Saathi';
  const reorderText = `${T('reorder_msg', { shop })}\n${o.low_items.map((p) => `• ${p.name} — ${p.reorder_qty} ${U(p.unit)}`).join('\n')}`;
  const slowRow = (x, extra) => `<li class="tx"><div class="main"><b>${esc(pname(x))}</b> <span class="small">${fmt(x.quantity)} ${esc(U(x.unit))} · ${esc(T('money_tied', { v: inr(x.money_tied) }))}</span><div class="small muted">${esc(extra)} · ${esc(T('last_sold', { d: x.last_sold ? new Date(x.last_sold).toLocaleDateString('en-IN') : T('never') }))}</div></div></li>`;
  v.innerHTML = `
    <div class="tiles">
      <button class="tile" data-act="go" data-v="stock"><span class="small muted">${T('t_products')}</span><b>${o.total_products}</b></button>
      <button class="tile" data-act="go" data-v="stock"><span class="small muted">${T('t_value')}</span><b>${inr(o.stock_value_cost)}</b></button>
      <button class="tile" data-act="go" data-v="stock" data-filter="low"><span class="small muted">${T('t_low')}</span><b class="state-low">${o.low}</b></button>
      <button class="tile" data-act="go" data-v="stock" data-filter="out"><span class="small muted">${T('t_out')}</span><b class="state-out">${o.out + o.negative}</b></button>
    </div>
    <div class="card" style="margin-top:8px"><span class="small muted">${T('t_today')}</span><b style="display:block;font-size:1.4rem">${inr(o.today.sales)}</b><span class="small muted">${o.today.entries} · ${T('a_purchase')} ${inr(o.today.purchases)}</span></div>
    <h2>${T('reorder')}</h2>
    ${o.low_items.length ? `<ul class="list">${o.low_items.map((p) => `<li><button class="item ${p.state}" data-act="open-product" data-v="${p.id}"><span class="name"><b>${esc(pname(p))}</b><span class="small muted">→ ${p.reorder_qty} ${esc(U(p.unit))}</span></span><span class="qty">${fmt(p.quantity)} <span class="small">${esc(U(p.unit))}</span></span></button></li>`).join('')}</ul>
      <a class="btn primary block" style="display:flex;align-items:center;justify-content:center;margin-top:8px;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(reorderText)}">${T('share_wa')}</a>` : `<p class="muted">✓</p>`}
    <h2>${T('recent_tx')}</h2>
    ${o.recent.map(txHtml).join('') || `<p class="muted">${T('khata_empty')}</p>`}
    <h2>${T('top_sellers')}</h2>
    ${o.today.top.map((x) => `<div class="bar"><span>${esc(x.name)}</span><span class="track"><span class="fill" style="width:${Math.round(((x.amount || x.qty) / maxTop) * 100)}%"></span></span><span class="small">${inr(x.amount)}</span></div>`).join('') || `<p class="muted">${T('none')}</p>`}
    <h2>${T('slow')}</h2>
    ${s.status === 'insufficient_records'
      ? `<p class="muted">${T('insufficient')} ${T('coverage', { a: s.coverage.active_days, d: s.days })}</p>`
      : `<p class="small muted">${T('coverage', { a: s.coverage.active_days, d: s.days })}</p>
        ${s.no_sales.length ? `<b>${T('no_sales')}</b><ul class="list">${s.no_sales.map((x) => slowRow(x, T('no_sales'))).join('')}</ul>` : ''}
        ${s.slow.length ? `<b>${T('slow_items')}</b><ul class="list">${s.slow.map((x) => slowRow(x, T('days_stock', { n: x.days_of_stock }))).join('')}</ul>` : ''}
        ${s.cant_tell.length ? `<b>${T('cant_tell')}</b><ul class="list">${s.cant_tell.map((x) => slowRow(x, T('recount_drop'))).join('')}</ul>` : ''}
        ${!s.no_sales.length && !s.slow.length && !s.cant_tell.length ? '<p class="muted">✓</p>' : ''}`}
    ${micHtml(true)}`;
}
async function refreshOverviewData() {
  try {
    S.overview = await api('GET', '/api/overview');
  } catch (e) {
    toast(e.message, 'err');
  }
}

function openSettings() {
  const h = S.health?.providers;
  openSheet(`
    <div class="sheet-head"><h3>${T('settings')}</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>
    <div class="form">
      <label>${T('app_lang')}</label>
      <div class="chips">${[['en', 'English'], ['hi', 'हिन्दी'], ['ta', 'தமிழ்']].map(([k, n]) => `<button class="chip" data-act="set-lang" data-v="${k}" aria-pressed="${L() === k}">${n}</button>`).join('')}</div>
      <label>${T('voice_lang')}</label>
      <select class="field" data-act="set-voice">${Object.entries(VOICE_LOCALES).map(([k, n]) => `<option value="${k}" ${voiceLocale() === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <label><input type="checkbox" data-act="toggle" data-v="speak" ${S.set.speak ? 'checked' : ''}> ${T('speak')}</label>
      <label><input type="checkbox" data-act="toggle" data-v="autosave" ${S.set.autosave ? 'checked' : ''}> ${T('autosave')}</label>
      <label>${T('shop')}</label><input class="field" data-act="set-shop" value="${esc(S.set.shop)}" maxlength="60">
      <label>${T('providers')}</label>
      <p class="small muted">NLU: ${esc(h?.nlu.active || '?')} (${esc(h?.nlu.state || '?')}) · STT: ${esc(h?.stt.active || '?')} (${esc(h?.stt.state || '?')})</p>
    </div>`);
}

function langPicker() {
  $('#overlay').innerHTML = `<div class="sheet" role="dialog" aria-modal="true" style="top:0;border-radius:0;max-height:none">
    <h2 style="text-align:center">Choose your language · अपनी भाषा चुनें · உங்கள் மொழி</h2>
    <div class="langs">${[['en', 'English'], ['hi', 'हिन्दी'], ['ta', 'தமிழ்']].map(([k, n]) => `<button class="btn" data-act="first-lang" data-v="${k}">${n}</button>`).join('')}</div>
    <p class="small muted" style="text-align:center">You can mix English, Hindi and Tamil freely when speaking.</p></div>`;
}

const VIEWS = { bolo: renderBolo, stock: renderStock, khata: renderKhata, overview: renderOverview };
function renderView() {
  if (!VIEWS[S.tab]) S.tab = 'bolo';
  document.documentElement.lang = L();
  document.querySelectorAll('[data-t]').forEach((el) => (el.textContent = T(el.dataset.t)));
  document.querySelectorAll('.tabs button').forEach((b) => (b.getAttribute('data-tab') === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('#langBtn').textContent = { en: 'EN', hi: 'हि', ta: 'த' }[L()];
  $('#brand').innerHTML = `Stock Saathi${S.set.shop ? `<small>${esc(S.set.shop)}</small>` : ''}`;
  setConn(S.conn);
  VIEWS[S.tab]($('#view'));
  renderInstallBar(); // re-translate the install banner on language change
}
function go(tab) {
  S.tab = tab;
  history.replaceState(null, '', `#/${tab}`);
  closeOverlay();
  renderView();
}

// ═══════════════ Events (one delegated handler) ═══════════════
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  const tabBtn = e.target.closest('.tabs button');
  if (tabBtn) return go(tabBtn.dataset.tab);
  if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'FORM') return;
  const { act, v, key } = el.dataset;
  switch (act) {
    case 'mic':
      if (S.listening) return stopListening();
      return startListening(S.draft?.question && $('#overlay .sheet[data-kind="draft"]') ? 'answer' : 'command');
    case 'answer-voice':
      return startListening('answer');
    case 'install':
      return runInstall();
    case 'install-later':
      return snoozeInstall(3);
    case 'example':
      return sendCommand([{ text: v }], 'text');
    case 'go':
      if (el.dataset.filter) S.stockFilter = el.dataset.filter;
      return go(v);
    case 'close-sheet':
      if ($('#overlay .sheet[data-kind="draft"]')) return closeOverlay(); // draft is kept, can be reopened
      return closeOverlay();
    case 'discard':
      closeDraft();
      return addFeed('app', STR[L()].cancel + ' ✓');
    case 'commit':
      return commitDraft();
    case 'answer':
      return answerDraft({ line_key: key, field: el.dataset.field, value: isNaN(Number(v)) || v === '' ? v : Number(v) });
    case 'set-action':
      return editLine(key, { action: v });
    case 'qty-step': {
      const line = S.draft.lines.find((l) => l.key === key);
      const next = Math.max(0, (Number(line.quantity) || 0) + Number(el.dataset.d));
      return editLine(key, { quantity: next });
    }
    case 'remove-line':
      return editLine(key, { remove: true });
    case 'undo':
      return undoBatch(v);
    case 'stock-filter':
      S.stockFilter = v;
      return renderView();
    case 'open-product':
      return openProduct(v);
    case 'add-item':
      return openAddItem(v || '');
    case 'do-adjust': {
      const kind = el.dataset.kind;
      const qty = Number($(kind === 'recount' ? '#recountQty' : '#adjQty').value);
      const action = kind === 'recount' ? 'recount' : $('#adjAction').value;
      if (!Number.isFinite(qty) || qty < 0 || (kind !== 'recount' && qty === 0)) return toast(T('need_quantity'), 'warn');
      try {
        const r = await api('POST', '/api/adjust', { client_request_id: uuid(), product_id: Number(v), action, quantity: qty, lang: L() });
        if (!r.batch?.id) throw new Error(T('unknown_outcome'));
        closeOverlay();
        toast(`✓ ${r.reply.text}`, 'ok', { label: T('undo'), run: () => undoBatch(r.batch.id) });
        speak(r.reply.text);
        loadProducts();
        renderView();
      } catch (err) {
        toast(`✕ ${T('not_saved')}: ${err.message}`, 'err');
      }
      return;
    }
    case 'archive':
      try {
        await api('PATCH', `/api/products/${v}`, { archived: true });
        closeOverlay();
        loadProducts();
        renderView();
      } catch (err) {
        toast(err.message, 'err');
      }
      return;
    case 'set-lang':
    case 'first-lang':
      S.set.lang = v;
      S.set.voice = null;
      save('ss_settings', S.set);
      closeOverlay();
      if (S.draft?.lines?.length) S.draft.lang = v;
      return renderView();
    default:
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  const { act, key, v } = el.dataset;
  if (!act) return;
  const numVal = el.value === '' ? '' : Number(el.value);
  switch (act) {
    case 'qty-input':
      return editLine(key, { quantity: numVal });
    case 'pack-input':
      return editLine(key, { pack_size: numVal });
    case 'remember':
      return editLine(key, { remember_pack: el.checked });
    case 'amount':
      return editLine(key, { amount: numVal });
    case 'unit-price':
      return editLine(key, { unit_price: numVal });
    case 'price-type':
      return editLine(key, { price_type: el.value });
    case 'set-action-more':
      if (el.value) editLine(key, { action: el.value });
      return;
    case 'set-product':
      if (el.value === 'new') return answerDraft({ line_key: key, field: 'product', value: 'new' });
      if (el.value) return editLine(key, { product_id: Number(el.value) });
      return;
    case 'set-voice':
      S.set.voice = el.value;
      return save('ss_settings', S.set);
    case 'toggle':
      S.set[v] = el.checked;
      return save('ss_settings', S.set);
    case 'set-shop':
      S.set.shop = el.value.trim();
      save('ss_settings', S.set);
      return renderView();
    default:
  }
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  const act = f.dataset.act;
  if (!act) return;
  e.preventDefault();
  if (act === 'text-form') {
    const input = $('#textCmd');
    const text = input.value.trim();
    input.value = '';
    return sendCommand([{ text }], 'text');
  }
  const data = Object.fromEntries(new FormData(f));
  const num = (x) => (x === '' || x == null ? null : Number(x));
  try {
    if (act === 'create-product') {
      if (!data.unit) return toast(T('need_unit'), 'warn');
      const r = await api('POST', '/api/products', {
        client_request_id: uuid(), name: data.name, unit: data.unit, quantity: num(data.quantity) || 0, sell_price: num(data.sell_price), cost_price: num(data.cost_price),
        low_stock: num(data.low_stock) ?? 5, local_names: { hi: data.hi, ta: data.ta },
      });
      if (!r.batch?.id) throw new Error(T('unknown_outcome'));
      toast(`✓ ${T('saved')}: ${data.name}`, 'ok', { label: T('undo'), run: () => undoBatch(r.batch.id) });
    } else if (act === 'edit-product') {
      await api('PATCH', `/api/products/${f.dataset.v}`, {
        sell_price: num(data.sell_price), cost_price: num(data.cost_price), low_stock: num(data.low_stock) ?? 5, category: data.category || null,
        local_names: { hi: data.hi, ta: data.ta }, aliases: data.aliases.split(',').map((s) => s.trim()).filter(Boolean),
      });
      toast(`✓ ${T('saved')}`, 'ok');
    }
    closeOverlay();
    loadProducts();
    renderView();
  } catch (err) {
    toast(`✕ ${T('not_saved')}: ${err.message}`, 'err');
  }
});

$('#langBtn').onclick = () => {
  const order = ['en', 'hi', 'ta'];
  S.set.lang = order[(order.indexOf(L()) + 1) % 3];
  S.set.voice = null;
  save('ss_settings', S.set);
  renderView();
};
$('#settingsBtn').onclick = openSettings;
window.addEventListener('error', () => toast(T('err'), 'err'));
window.addEventListener('unhandledrejection', () => toast(T('err'), 'err'));
document.addEventListener('visibilitychange', pollHealth);

// ═══════════════ Install prompt (phones only) ═══════════════
// Android Chrome/Edge/Samsung: native prompt via beforeinstallprompt. iPhone/iPad have no API, so we
// show "Share → Add to Home Screen". Other mobile browsers get menu instructions. Never shown when
// already installed or on desktop; "Not now" snoozes it for 3 days.
const INSTALL = { evt: null, kind: null, ready: false };
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 820;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function renderInstallBar() {
  const bar = $('#installBar');
  if (!bar) return;
  const show = INSTALL.ready && INSTALL.kind && S.set.lang && !isStandalone() && isPhone() && Date.now() > load('ss_install_snooze', 0);
  bar.classList.toggle('hidden', !show);
  if (!show) return;
  const body = INSTALL.kind === 'prompt' ? T('install_body') : INSTALL.kind === 'ios' ? T('install_ios') : T('install_manual');
  bar.innerHTML = `<img src="/icon-192.png" alt=""><div class="txt"><b>${esc(T('install_title'))}</b>${esc(body)}</div>${
    INSTALL.kind === 'prompt' ? `<button class="btn primary" data-act="install">${esc(T('install_btn'))}</button>` : ''
  }<button class="x" data-act="install-later" aria-label="${esc(T('install_later'))}" title="${esc(T('install_later'))}">✕</button>`;
}
function snoozeInstall(days) {
  save('ss_install_snooze', Date.now() + days * 864e5);
  renderInstallBar();
}
async function runInstall() {
  const ev = INSTALL.evt;
  if (!ev) return;
  INSTALL.evt = null; // a prompt event can be used only once
  ev.prompt();
  const { outcome } = await ev.userChoice;
  if (outcome === 'accepted') INSTALL.kind = null;
  else snoozeInstall(3);
  renderInstallBar();
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // show our own banner instead of the browser's mini-infobar
  INSTALL.evt = e;
  INSTALL.kind = 'prompt';
  renderInstallBar();
});
window.addEventListener('appinstalled', () => {
  INSTALL.evt = null;
  snoozeInstall(3650);
});
setTimeout(() => { // let the screen settle first
  INSTALL.ready = true;
  if (!INSTALL.kind && isIOS()) INSTALL.kind = 'ios';
  renderInstallBar();
}, 4000);
setTimeout(() => { // browser never offered a native prompt → show menu instructions instead
  if (!INSTALL.kind) INSTALL.kind = 'manual';
  renderInstallBar();
}, 20000);

// ═══════════════ Boot ═══════════════
const qpLang = new URLSearchParams(location.search).get('lang'); // demo links: /?lang=hi#/bolo
if (qpLang && STR[qpLang]) {
  S.set.lang = qpLang;
  save('ss_settings', S.set);
}
renderView();
if (!S.set.lang) langPicker();
pollHealth();
loadProducts();
setInterval(pollHealth, 30000);
if (S.draft?.lines?.length && S.draft.status !== 'cancelled') setTimeout(openDraftSheet, 300); // resume an unfinished entry
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
