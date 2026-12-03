/* Tools AI — tiny i18n (en / bn) */
export const STRINGS = {
  en: {
    'nav.tools': 'Tools',
    'nav.roadmap': 'Roadmap',
    'nav.about': 'About',
    'hero.title': 'AI tools that run where you want them to',
    'hero.sub':
      'Every tool below runs inference on a versioned, checksum-verified model. Prefer privacy? Inference happens entirely in your browser. Need raw power? Route it to the server API instead.',
    'tools.enable': 'Enabled',
    'tools.settings': 'Settings',
    'tools.open': 'Open tool',
    'tools.soon': 'Planned',
    'tools.disabled': 'Disabled by you',
    'global.title': 'Global settings',
    'global.sub': 'These apply to every tool. Stored in this browser only.',
    'global.language': 'Language',
    'global.theme': 'Theme',
    'global.theme.light': 'Light',
    'global.theme.dark': 'Dark',
    'global.cache': 'Cache the model in this browser',
    'global.cacheHint': 'The 42 MB model downloads once, then loads from the browser cache (instant on repeat visits).',
    'global.clearCache': 'Clear model cache',
    'global.cleared': 'Model cache cleared.',
    'global.export': 'Export settings (JSON)',
    'global.import': 'Import settings…',
    'global.reset': 'Reset everything',
    'global.resetDone': 'All settings reset.',
    'export.copied': 'Settings file downloaded.',
    'import.bad': 'That file is not valid Tools AI settings.',
    'import.ok': 'Settings imported.',
    'settings.resetTool': 'Reset to defaults',
    'settings.close': 'Close',
    'settings.applyNote': 'Changes apply immediately.',
    'common.cancel': 'Cancel',
    'tool.back': 'All tools',
    'tool.settings': 'Tool settings',
    'rb.title': 'Background Remover',
    'rb.drop': 'Drop an image here, click to browse, or paste from clipboard',
    'rb.dropHint': 'PNG · JPEG · WebP — processed locally unless you choose Server mode',
    'rb.run': 'Remove background',
    'rb.rerun': 'Re-run inference',
    'rb.downloading': 'Preparing download…',
    'rb.download': 'Download result',
    'rb.view.original': 'Original',
    'rb.view.result': 'Cutout',
    'rb.view.compare': 'Compare',
    'rb.presets': 'Mask presets',
    'rb.status.idle': 'Idle — load an image to start.',
    'rb.status.loadingModel': 'Loading model ({p}%)…',
    'rb.status.creating': 'Preparing inference engine…',
    'rb.status.running': 'Running inference ({mode})…',
    'rb.status.done': 'Done in {ms} ms on {mode}.',
    'rb.status.fallback': 'Local WASM unavailable here — switched to Server mode.',
    'rb.err.noImage': 'Load an image first.',
    'rb.err.server': 'Server inference failed: {msg}',
    'rb.err.local': 'Local inference failed: {msg}',
    'rb.err.localUnavailable':
      'This browser context cannot run local WASM (no cross-origin isolation). Pick "Auto" or "Server" in settings.',
    'rb.paste': 'Pasted image loaded.',
    'rb.fileTooBig': 'Image too large (max 40 megapixels).',
    'rb.notImage': 'That file is not a supported image.',
    'rb.cacheOff': 'Model cache is off — the model re-downloads each run.',
    'roadmap.title': 'Service improvement roadmap',
    'roadmap.sub': 'What is done, what is next, and what is later. Updated each release.',
    'roadmap.done': 'Shipped',
    'roadmap.now': 'In progress / next',
    'roadmap.later': 'Later',
    'footer.built': 'Built as a zero-dependency Node service + static app.',
    'footer.model': 'Model: ISNet-small (quantized) · Runtime: onnxruntime-web 1.31.1 WASM',
  },
  bn: {
    'nav.tools': 'টুলসমূহ',
    'nav.roadmap': 'রোডম্যাপ',
    'nav.about': 'পরিচিতি',
    'hero.title': 'AI টুল, যেখানে আপনি চান সেখানেই চলে',
    'hero.sub':
      'নিচের প্রতিটি টুল চেকসাম-ভেরিফাইড মডেল দিয়ে ইনফারেন্স চালায়। প্রাইভেসি চান? পুরো ইনফারেন্স আপনার ব্রাউজারেই হয়। শক্তি দরকার? সার্ভার API-তে পাঠিয়ে দিন।',
    'tools.enable': 'চালু',
    'tools.settings': 'সেটিংস',
    'tools.open': 'টুল খুলুন',
    'tools.soon': 'আসছে',
    'tools.disabled': 'আপনি বন্ধ করে রেখেছেন',
    'global.title': 'গ্লোবাল সেটিংস',
    'global.sub': 'এগুলো সব টুলে প্রযোজ্য। শুধু এই ব্রাউজারে সংরক্ষিত।',
    'global.language': 'ভাষা',
    'global.theme': 'থিম',
    'global.theme.light': 'লাইট',
    'global.theme.dark': 'ডার্ক',
    'global.cache': 'মডেল এই ব্রাউজারে ক্যাশ করুন',
    'global.cacheHint': '৪২ MB মডেল একবার নামে, তারপর ব্রাউজার ক্যাশ থেকে সাথে সাথেই লোড হয়।',
    'global.clearCache': 'মডেল ক্যাশ মুছুন',
    'global.cleared': 'মডেল ক্যাশ মুছে ফেলা হয়েছে।',
    'global.export': 'সেটিংস এক্সপোর্ট (JSON)',
    'global.import': 'সেটিংস ইমপোর্ট…',
    'global.reset': 'সব রিসেট',
    'global.resetDone': 'সব সেটিংস রিসেট হয়েছে।',
    'export.copied': 'সেটিংস ফাইল ডাউনলোড হয়েছে।',
    'import.bad': 'ফাইলটি Tools AI সেটিংস নয়।',
    'import.ok': 'সেটিংস ইমপোর্ট হয়েছে।',
    'settings.resetTool': 'ডিফল্টে ফিরুন',
    'settings.close': 'বন্ধ',
    'settings.applyNote': 'পরিবর্তন সাথে সাথেই প্রযোজ্য।',
    'common.cancel': 'বাতিল',
    'tool.back': 'সব টুল',
    'tool.settings': 'টুল সেটিংস',
    'rb.title': 'ব্যাকগ্রাউন্ড রিমুভার',
    'rb.drop': 'ছবি এখানে ড্রপ করুন, ক্লিক করে বেছে নিন, বা ক্লিপবোর্ড থেকে পেস্ট করুন',
    'rb.dropHint': 'PNG · JPEG · WebP — সার্ভার মোড না বাছলে লোকালেই প্রসেস হয়',
    'rb.run': 'ব্যাকগ্রাউন্ড সরান',
    'rb.rerun': 'আবার ইনফারেন্স চালাও',
    'rb.downloading': 'ডাউনলোড প্রস্তুত হচ্ছে…',
    'rb.download': 'ফলাফল ডাউনলোড',
    'rb.view.original': 'আসল',
    'rb.view.result': 'কাটআউট',
    'rb.view.compare': 'তুলনা',
    'rb.presets': 'মাস্ক প্রিসেট',
    'rb.status.idle': 'নিষ্ক্রিয় — ছবি দিলে শুরু হবে।',
    'rb.status.loadingModel': 'মডেল লোড হচ্ছে ({p}%)…',
    'rb.status.creating': 'ইনফারেন্স ইঞ্জিন প্রস্তুত হচ্ছে…',
    'rb.status.running': 'ইনফারেন্স চলছে ({mode})…',
    'rb.status.done': '{ms} ms-এ সম্পন্ন ({mode})।',
    'rb.status.fallback': 'এখানে লোকাল WASM নেই — সার্ভার মোড়ে চলে যাচ্ছে।',
    'rb.err.noImage': 'আগে একটি ছবি দিন।',
    'rb.err.server': 'সার্ভার ইনফারেন্স ব্যর্থ: {msg}',
    'rb.err.local': 'লোকাল ইনফারেন্স ব্যর্থ: {msg}',
    'rb.err.localUnavailable':
      'এই ব্রাউজার কনটেক্সটে লোকাল WASM চলবে না (ক্রস-অরিজিন আইসোলেশন নেই)। সেটিংসে "অটো" বা "সার্ভার" বাছুন।',
    'rb.paste': 'পেস্ট করা ছবি লোড হয়েছে।',
    'rb.fileTooBig': 'ছবি খুব বড় (সর্বোচ্চ ৪০ মেগাপিক্সেল)।',
    'rb.notImage': 'এই ফাইলটি সমর্থিত ছবি নয়।',
    'rb.cacheOff': 'মডেল ক্যাশ বন্ধ — প্রতিবার মডেল নামতে হবে।',
    'roadmap.title': 'সার্ভিস উন্নয়নের রোডম্যাপ',
    'roadmap.sub': 'কী হয়েছে, কী চলছে, কী পরে। প্রতি রিলিজে হালনাগাদ।',
    'roadmap.done': 'শিপ হয়েছে',
    'roadmap.now': 'চলছে / পরবর্তী',
    'roadmap.later': 'পরে',
    'footer.built': 'জিরো-ডিপেন্ডেন্সি Node সার্ভিস + স্ট্যাটিক অ্যাপ হিসেবে নির্মিত।',
    'footer.model': 'মডেল: ISNet-small (কোয়ান্টাইজড) · রানটাইম: onnxruntime-web 1.31.1 WASM',
  },
};

export function detectLang() {
  const nav = (navigator.language || 'en').toLowerCase();
  return nav.startsWith('bn') ? 'bn' : 'en';
}

let current = 'en';
export function setLang(l) {
  current = STRINGS[l] ? l : 'en';
  document.documentElement.lang = current;
}
export function getLang() {
  return current;
}
export function t(key, vars) {
  let s = (STRINGS[current] && STRINGS[current][key]) || STRINGS.en[key] || key;
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, vars[k]);
  return s;
}
/** Pick the localized field of an object: obj.name vs obj.nameBn */
export function pick(obj, field) {
  const bn = obj[field + 'Bn'];
  if (current === 'bn' && bn) return bn;
  return obj[field];
}