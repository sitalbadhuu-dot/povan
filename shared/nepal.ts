// Nepal administrative divisions, used by every address, vendor, organization and
// requirement form, and validated on the server. Keep location data here only.
//
// Provinces and all 77 districts are complete. Municipality lists cover the main
// commercial districts; forms accept a typed municipality for districts not listed yet.
// To extend, add entries to MUNICIPALITIES. Nothing else needs to change.

export const PROVINCES = ['Koshi', 'Madhesh', 'Bagmati', 'Gandaki', 'Lumbini', 'Karnali', 'Sudurpashchim'] as const;
export type Province = (typeof PROVINCES)[number];

export const DISTRICTS: Record<Province, string[]> = {
  Koshi: ['Bhojpur', 'Dhankuta', 'Ilam', 'Jhapa', 'Khotang', 'Morang', 'Okhaldhunga', 'Panchthar', 'Sankhuwasabha', 'Solukhumbu', 'Sunsari', 'Taplejung', 'Terhathum', 'Udayapur'],
  Madhesh: ['Bara', 'Dhanusha', 'Mahottari', 'Parsa', 'Rautahat', 'Saptari', 'Sarlahi', 'Siraha'],
  Bagmati: ['Bhaktapur', 'Chitwan', 'Dhading', 'Dolakha', 'Kathmandu', 'Kavrepalanchok', 'Lalitpur', 'Makwanpur', 'Nuwakot', 'Ramechhap', 'Rasuwa', 'Sindhuli', 'Sindhupalchok'],
  Gandaki: ['Baglung', 'Gorkha', 'Kaski', 'Lamjung', 'Manang', 'Mustang', 'Myagdi', 'Nawalpur', 'Parbat', 'Syangja', 'Tanahun'],
  Lumbini: ['Arghakhanchi', 'Banke', 'Bardiya', 'Dang', 'Eastern Rukum', 'Gulmi', 'Kapilvastu', 'Palpa', 'Parasi', 'Pyuthan', 'Rolpa', 'Rupandehi'],
  Karnali: ['Dailekh', 'Dolpa', 'Humla', 'Jajarkot', 'Jumla', 'Kalikot', 'Mugu', 'Salyan', 'Surkhet', 'Western Rukum'],
  Sudurpashchim: ['Achham', 'Baitadi', 'Bajhang', 'Bajura', 'Dadeldhura', 'Darchula', 'Doti', 'Kailali', 'Kanchanpur'],
};

export const MUNICIPALITIES: Record<string, string[]> = {
  Kathmandu: ['Kathmandu Metropolitan City', 'Budhanilkantha', 'Chandragiri', 'Dakshinkali', 'Gokarneshwar', 'Kageshwori Manohara', 'Kirtipur', 'Nagarjun', 'Shankharapur', 'Tarakeshwar', 'Tokha'],
  Lalitpur: ['Lalitpur Metropolitan City', 'Godawari', 'Mahalaxmi', 'Bagmati Rural Municipality', 'Konjyosom Rural Municipality', 'Mahankal Rural Municipality'],
  Bhaktapur: ['Bhaktapur', 'Changunarayan', 'Madhyapur Thimi', 'Suryabinayak'],
  Kavrepalanchok: ['Banepa', 'Dhulikhel', 'Mandandeupur', 'Namobuddha', 'Panauti', 'Panchkhal'],
  Makwanpur: ['Hetauda Sub-Metropolitan City', 'Thaha'],
  Chitwan: ['Bharatpur Metropolitan City', 'Kalika', 'Khairahani', 'Madi', 'Rapti', 'Ratnanagar', 'Ichchhakamana Rural Municipality'],
  Kaski: ['Pokhara Metropolitan City', 'Annapurna Rural Municipality', 'Machhapuchchhre Rural Municipality', 'Madi Rural Municipality', 'Rupa Rural Municipality'],
  Morang: ['Biratnagar Metropolitan City', 'Belbari', 'Letang', 'Pathari-Shanischare', 'Rangeli', 'Ratuwamai', 'Sundar Haraincha', 'Sunawarshi', 'Urlabari'],
  Sunsari: ['Dharan Sub-Metropolitan City', 'Itahari Sub-Metropolitan City', 'Barahachhetra', 'Duhabi', 'Inaruwa', 'Ramdhuni'],
  Jhapa: ['Arjundhara', 'Bhadrapur', 'Birtamod', 'Damak', 'Gauradaha', 'Kankai', 'Mechinagar', 'Shivasatakshi'],
  Parsa: ['Birgunj Metropolitan City', 'Bahudarmai', 'Parsagadhi', 'Pokhariya'],
  Dhanusha: ['Janakpurdham Sub-Metropolitan City', 'Chhireshwarnath', 'Dhanushadham', 'Ganeshman Charnath', 'Mithila', 'Sabaila'],
  Rupandehi: ['Butwal Sub-Metropolitan City', 'Devdaha', 'Lumbini Sanskritik', 'Sainamaina', 'Siddharthanagar', 'Tilottama'],
  Banke: ['Nepalgunj Sub-Metropolitan City', 'Kohalpur'],
  Dang: ['Ghorahi Sub-Metropolitan City', 'Tulsipur Sub-Metropolitan City', 'Lamahi'],
  Surkhet: ['Birendranagar', 'Bheriganga', 'Gurbhakot', 'Lekbesi', 'Panchapuri'],
  Kailali: ['Dhangadhi Sub-Metropolitan City', 'Bhajani', 'Gauriganga', 'Ghodaghodi', 'Godawari', 'Lamki Chuha', 'Tikapur'],
  Kanchanpur: ['Bhimdatta', 'Bedkot', 'Belauri', 'Krishnapur', 'Punarbas', 'Shuklaphanta'],
};

export function districtsOf(province?: string): string[] {
  return province && province in DISTRICTS ? DISTRICTS[province as Province] : [];
}
export function municipalitiesOf(district?: string): string[] {
  return (district && MUNICIPALITIES[district]) || [];
}
export function provinceOfDistrict(district: string): Province | undefined {
  return PROVINCES.find((p) => DISTRICTS[p].includes(district));
}
export function isValidLocation(province: string, district: string) {
  return districtsOf(province).includes(district);
}

/** Nepal mobile (96/97/98 + 8 digits) or landline (area code + 6–7 digits), optional +977. */
export const NEPAL_PHONE_RE = /^(?:(?:\+?977[- ]?)(?:9[678]\d{8}|[1-9]\d?[- ]?\d{6,7})|9[678]\d{8}|0[1-9]\d?[- ]?\d{6,7})$/;
export function isNepalPhone(s: string) {
  return NEPAL_PHONE_RE.test(s.replace(/\s+/g, ' ').trim());
}

export function formatAddress(a: { street?: string; ward?: number; municipality?: string; district?: string; province?: string; line1?: string; city?: string; landmark?: string }) {
  if (!a.municipality && (a.line1 || a.city)) return [a.line1, a.city, a.district].filter(Boolean).join(', ');
  const muni = a.municipality ? `${a.municipality}${a.ward ? `-${a.ward}` : ''}` : '';
  return [a.street, a.landmark ? (/^near\b/i.test(a.landmark) ? a.landmark : `near ${a.landmark}`) : '', muni, a.district, a.province ? `${a.province} Province` : ''].filter(Boolean).join(', ');
}
