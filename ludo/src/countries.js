// Countries a player can pick in the profile; the flag shows next to their name in games.
// The flag is built from the two-letter code, so no pictures are needed.
export const COUNTRIES = [
  ['BD', 'বাংলাদেশ', 'Bangladesh'], ['IN', 'ভারত', 'India'], ['PK', 'পাকিস্তান', 'Pakistan'], ['NP', 'নেপাল', 'Nepal'],
  ['LK', 'শ্রীলঙ্কা', 'Sri Lanka'], ['BT', 'ভুটান', 'Bhutan'], ['MV', 'মালদ্বীপ', 'Maldives'], ['MM', 'মিয়ানমার', 'Myanmar'],
  ['SA', 'সৌদি আরব', 'Saudi Arabia'], ['AE', 'সংযুক্ত আরব আমিরাত', 'United Arab Emirates'], ['QA', 'কাতার', 'Qatar'],
  ['KW', 'কুয়েত', 'Kuwait'], ['OM', 'ওমান', 'Oman'], ['BH', 'বাহরাইন', 'Bahrain'], ['MY', 'মালয়েশিয়া', 'Malaysia'],
  ['SG', 'সিঙ্গাপুর', 'Singapore'], ['ID', 'ইন্দোনেশিয়া', 'Indonesia'], ['TR', 'তুরস্ক', 'Turkey'], ['EG', 'মিশর', 'Egypt'],
  ['GB', 'যুক্তরাজ্য', 'United Kingdom'], ['US', 'যুক্তরাষ্ট্র', 'United States'], ['CA', 'কানাডা', 'Canada'],
  ['AU', 'অস্ট্রেলিয়া', 'Australia'], ['NZ', 'নিউজিল্যান্ড', 'New Zealand'], ['IT', 'ইতালি', 'Italy'], ['DE', 'জার্মানি', 'Germany'],
  ['FR', 'ফ্রান্স', 'France'], ['ES', 'স্পেন', 'Spain'], ['PT', 'পর্তুগাল', 'Portugal'], ['GR', 'গ্রিস', 'Greece'],
  ['SE', 'সুইডেন', 'Sweden'], ['JP', 'জাপান', 'Japan'], ['KR', 'দক্ষিণ কোরিয়া', 'South Korea'], ['CN', 'চীন', 'China'],
  ['ZA', 'দক্ষিণ আফ্রিকা', 'South Africa'], ['NG', 'নাইজেরিয়া', 'Nigeria'], ['BR', 'ব্রাজিল', 'Brazil'],
];
export function flag(cc) {
  if (!/^[A-Z]{2}$/.test(cc || '')) return '';
  return String.fromCodePoint(...[...cc].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
}
export function countryName(cc, lang = 'bn') {
  const c = COUNTRIES.find(x => x[0] === cc);
  return c ? (lang === 'bn' ? c[1] : c[2]) : '';
}
// a first guess from the phone's language and time zone
export function guessCountry() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz === 'Asia/Dhaka') return 'BD';
    const map = { 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Karachi': 'PK', 'Asia/Kathmandu': 'NP', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Asia/Muscat': 'OM', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Singapore': 'SG', 'Europe/London': 'GB', 'Europe/Rome': 'IT' };
    if (map[tz]) return map[tz];
    const reg = (navigator.language || '').split('-')[1];
    if (reg && COUNTRIES.some(c => c[0] === reg.toUpperCase())) return reg.toUpperCase();
  } catch {}
  return '';
}
