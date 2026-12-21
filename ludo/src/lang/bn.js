// v56: Bangla needs no dictionary; only the English words that slip into the text get Bangla letters.
// v56: English words that slip into the text, written in this language's own script
export const latin = [
  [/(^|[^A-Za-z0-9])1 vs 1(?=[^A-Za-z0-9]|$)/g, "$1১ বনাম ১"],
  [/(^|[^A-Za-z0-9])2 vs 2(?=[^A-Za-z0-9]|$)/g, "$1২ বনাম ২"],
  [/(^|[^A-Za-z0-9])Play Games(?=[^A-Za-z0-9]|$)/g, "$1প্লে গেমস"],
  [/(^|[^A-Za-z0-9])Play Store(?=[^A-Za-z0-9]|$)/g, "$1প্লে স্টোর"],
  [/(^|[^A-Za-z0-9])Google(?=[^A-Za-z0-9]|$)/g, "$1গুগল"],
  [/(^|[^A-Za-z0-9])AI(?=[^A-Za-z0-9]|$)/g, "$1এআই"],
  [/(^|[^A-Za-z0-9])SMS(?=[^A-Za-z0-9]|$)/g, "$1এসএমএস"],
  [/(^|[^A-Za-z0-9])VS(?=[^A-Za-z0-9]|$)/g, "$1বনাম"],
  [/(^|[^A-Za-z0-9])vs(?=[^A-Za-z0-9]|$)/g, "$1বনাম"],
  [/(^|[^A-Za-z0-9])Android(?=[^A-Za-z0-9]|$)/g, "$1অ্যান্ড্রয়েড"],
  [/(^|[^A-Za-z0-9])Chrome(?=[^A-Za-z0-9]|$)/g, "$1ক্রোম"],
  [/(^|[^A-Za-z0-9])APK(?=[^A-Za-z0-9]|$)/g, "$1এপিকে"],
  [/(^|[^A-Za-z0-9])Update(?=[^A-Za-z0-9]|$)/g, "$1আপডেট"],
  [/(^|[^A-Za-z0-9])Install(?=[^A-Za-z0-9]|$)/g, "$1ইনস্টল"],
  [/(^|[^A-Za-z0-9])Supabase(?=[^A-Za-z0-9]|$)/g, "$1সার্ভার"],
  [/(^|[^A-Za-z0-9])OK(?=[^A-Za-z0-9]|$)/g, "$1ঠিক আছে"],
];
