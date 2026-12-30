export type Localized = { en: string; mr: string; hi: string }
export type Risk = 'Low' | 'Moderate' | 'High'
export type Band = 'lt1h' | 'h1to2' | 'gt2h' | 'lt15' | 'm15to30' | 'gt30'

export const DIVISIONS = [
  { id: 'konkan', en: 'Konkan', mr: 'कोकण', hi: 'कोंकण' },
  { id: 'nashik', en: 'Nashik', mr: 'नाशिक', hi: 'नासिक' },
  { id: 'pune', en: 'Pune', mr: 'पुणे', hi: 'पुणे' },
  { id: 'chhatrapati-sambhajinagar', en: 'Chhatrapati Sambhajinagar (Marathwada)', mr: 'छत्रपती संभाजीनगर (मराठवाडा)', hi: 'छत्रपति संभाजीनगर (मराठवाड़ा)' },
  { id: 'amravati', en: 'Amravati (Vidarbha)', mr: 'अमरावती (विदर्भ)', hi: 'अमरावती (विदर्भ)' },
  { id: 'nagpur', en: 'Nagpur (Vidarbha)', mr: 'नागपूर (विदर्भ)', hi: 'नागपुर (विदर्भ)' },
]

const rows = [
  ['beed', 'Beed', 'बीड', 'chhatrapati-sambhajinagar'],
  ['kolhapur', 'Kolhapur', 'कोल्हापूर', 'pune'],
  ['gadchiroli', 'Gadchiroli', 'गडचिरोली', 'nagpur'],
  ['yavatmal', 'Yavatmal', 'यवतमाळ', 'amravati'],
  ['solapur', 'Solapur', 'सोलापूर', 'pune'],
  ['ratnagiri', 'Ratnagiri', 'रत्नागिरी', 'konkan'],
  ['nandurbar', 'Nandurbar', 'नंदुरबार', 'nashik'],
  ['palghar', 'Palghar', 'पालघर', 'konkan'],
  ['nagpur', 'Nagpur', 'नागपूर', 'nagpur'],
  ['nashik', 'Nashik', 'नाशिक', 'nashik'],
  ['latur', 'Latur', 'लातूर', 'chhatrapati-sambhajinagar'],
  ['ahilyanagar', 'Ahilyanagar', 'अहिल्यानगर', 'nashik'],
  ['akola', 'Akola', 'अकोला', 'amravati'],
  ['amravati', 'Amravati', 'अमरावती', 'amravati'],
  ['bhandara', 'Bhandara', 'भंडारा', 'nagpur'],
  ['buldhana', 'Buldhana', 'बुलढाणा', 'amravati'],
  ['chandrapur', 'Chandrapur', 'चंद्रपूर', 'nagpur'],
  ['dhule', 'Dhule', 'धुळे', 'nashik'],
  ['dharashiv', 'Dharashiv', 'धाराशिव', 'chhatrapati-sambhajinagar'],
  ['gondia', 'Gondia', 'गोंदिया', 'nagpur'],
  ['hingoli', 'Hingoli', 'हिंगोली', 'chhatrapati-sambhajinagar'],
  ['jalgaon', 'Jalgaon', 'जळगाव', 'nashik'],
  ['jalna', 'Jalna', 'जालना', 'chhatrapati-sambhajinagar'],
  ['mumbai-city', 'Mumbai City', 'मुंबई शहर', 'konkan'],
  ['mumbai-suburban', 'Mumbai Suburban', 'मुंबई उपनगर', 'konkan'],
  ['nanded', 'Nanded', 'नांदेड', 'chhatrapati-sambhajinagar'],
  ['nandurbar-2', 'Nandurbar Rural', 'नंदुरबार ग्रामीण', 'nashik'],
  ['parbhani', 'Parbhani', 'परभणी', 'chhatrapati-sambhajinagar'],
  ['raigad', 'Raigad', 'रायगड', 'konkan'],
  ['sangli', 'Sangli', 'सांगली', 'pune'],
  ['satara', 'Satara', 'सातारा', 'pune'],
  ['sindhudurg', 'Sindhudurg', 'सिंधुदुर्ग', 'konkan'],
  ['thane', 'Thane', 'ठाणे', 'konkan'],
  ['wardha', 'Wardha', 'वर्धा', 'amravati'],
  ['washim', 'Washim', 'वाशिम', 'amravati'],
  ['pune', 'Pune', 'पुणे', 'pune'],
  ['chhatrapati-sambhajinagar', 'Chhatrapati Sambhajinagar', 'छत्रपती संभाजीनगर', 'chhatrapati-sambhajinagar'],
] as const

const HI_DISTRICT: Record<string, string> = {
  beed: 'बीड', kolhapur: 'कोल्हापुर', gadchiroli: 'गढ़चिरौली', yavatmal: 'यवतमाल', solapur: 'सोलापुर',
  ratnagiri: 'रत्नागिरि', nandurbar: 'नंदुरबार', palghar: 'पालघर', nagpur: 'नागपुर', nashik: 'नासिक',
  latur: 'लातूर', ahilyanagar: 'अहिल्यानगर', akola: 'अकोला', amravati: 'अमरावती', bhandara: 'भंडारा',
  buldhana: 'बुलढाणा', chandrapur: 'चंद्रपुर', dhule: 'धुले', dharashiv: 'धाराशिव', gondia: 'गोंदिया',
  hingoli: 'हिंगोली', jalgaon: 'जलगाँव', jalna: 'जालना', 'mumbai-city': 'मुंबई शहर', 'mumbai-suburban': 'मुंबई उपनगर',
  nanded: 'नांदेड़', 'nandurbar-2': 'नंदुरबार ग्रामीण', parbhani: 'परभणी', raigad: 'रायगढ़', sangli: 'सांगली',
  satara: 'सतारा', sindhudurg: 'सिंधुदुर्ग', thane: 'ठाणे', wardha: 'वर्धा', washim: 'वाशिम', pune: 'पुणे',
  'chhatrapati-sambhajinagar': 'छत्रपति संभाजीनगर',
}

export const DISTRICTS = rows.map(([id, en, mr, division]) => ({
  id,
  name: { en, mr, hi: HI_DISTRICT[id] ?? mr },
  division,
}))
