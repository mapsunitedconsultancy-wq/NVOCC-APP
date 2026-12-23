/**
 * Round 11c, C1: ONE shared list of ports, ICDs and CFS used by every screen (booking, quote, MBL, LCL, EGM, IGM, DO).
 *
 * Rules for this file
 *  - Codes are UN/LOCODE (2-letter country + 3 characters). A code is written ONLY when it is known for sure.
 *    A place whose code is not certain is listed WITHOUT a code (blank) rather than with a guessed one.
 *  - ICDs use the UN/LOCODE of the city they stand in when that code is certain; CFS and unsure places have no code.
 *  - A company can add anything that is missing (Settings > Ports); those entries are kept per company, not here.
 */

export type PortKind = 'Seaport' | 'ICD' | 'CFS' | 'Inland';

export interface PortEntry {
  /** Stable key: the UN/LOCODE when there is one, otherwise "<country>-<slug of the name>". */
  id: string;
  /** UN/LOCODE, or '' when not known for sure. */
  code: string;
  name: string;
  country: string;
  countryCode: string;
  region: string;
  kind: PortKind;
  /** Other names people search for (JNPT, Vizag, Kochi ...). Not printed. */
  aka?: string;
  /** true for a port a company added itself (Settings > Ports). */
  custom?: boolean;
  /** Fix 9 C1/C2: latitude / longitude from UN/LOCODE, only when the list has them (never guessed). */
  lat?: number;
  lon?: number;
}

export const COUNTRY_NAMES: Record<string, string> = {
  IN: 'India', AE: 'United Arab Emirates', OM: 'Oman', SA: 'Saudi Arabia', KW: 'Kuwait', QA: 'Qatar', BH: 'Bahrain',
  IR: 'Iran', IQ: 'Iraq', JO: 'Jordan', EG: 'Egypt', SD: 'Sudan', DJ: 'Djibouti', ER: 'Eritrea', YE: 'Yemen',
  KE: 'Kenya', TZ: 'Tanzania', MZ: 'Mozambique', MG: 'Madagascar', MU: 'Mauritius', SO: 'Somalia',
  ZA: 'South Africa', NA: 'Namibia', AO: 'Angola', NG: 'Nigeria', GH: 'Ghana', CI: "Cote d'Ivoire", SN: 'Senegal',
  TG: 'Togo', BJ: 'Benin', CM: 'Cameroon', MA: 'Morocco', DZ: 'Algeria', TN: 'Tunisia', LY: 'Libya',
  ES: 'Spain', IT: 'Italy', FR: 'France', GR: 'Greece', MT: 'Malta', HR: 'Croatia', SI: 'Slovenia', TR: 'Turkey',
  CY: 'Cyprus', IL: 'Israel', LB: 'Lebanon', RO: 'Romania', BG: 'Bulgaria', UA: 'Ukraine',
  NL: 'Netherlands', BE: 'Belgium', DE: 'Germany', GB: 'United Kingdom', PT: 'Portugal', PL: 'Poland', SE: 'Sweden',
  DK: 'Denmark', FI: 'Finland', NO: 'Norway', LV: 'Latvia', EE: 'Estonia', RU: 'Russia', IE: 'Ireland',
  LK: 'Sri Lanka', PK: 'Pakistan', BD: 'Bangladesh', MV: 'Maldives',
  SG: 'Singapore', MY: 'Malaysia', TH: 'Thailand', VN: 'Vietnam', ID: 'Indonesia', PH: 'Philippines', KH: 'Cambodia',
  MM: 'Myanmar', BN: 'Brunei',
  CN: 'China', HK: 'Hong Kong', TW: 'Taiwan', KR: 'South Korea', JP: 'Japan',
  US: 'United States', CA: 'Canada',
  BR: 'Brazil', AR: 'Argentina', UY: 'Uruguay', CL: 'Chile', PE: 'Peru', CO: 'Colombia', EC: 'Ecuador', VE: 'Venezuela',
  PA: 'Panama', MX: 'Mexico', JM: 'Jamaica', DO: 'Dominican Republic',
  AU: 'Australia', NZ: 'New Zealand',
};

/** [UN/LOCODE, name, region]. The country comes from the first two letters of the code. */
type CodedRow = [string, string, string];

const CODED: CodedRow[] = [
  // ── India: seaports ───────────────────────────────────────────────────────────────────────
  ['INMUN', 'Mundra', 'India'],
  ['INIXY', 'Kandla', 'India'],
  ['INNSA', 'Nhava Sheva', 'India'],
  ['INBOM', 'Mumbai', 'India'],
  ['INPAV', 'Pipavav', 'India'],
  ['INHZR', 'Hazira', 'India'],
  ['INDAH', 'Dahej', 'India'],
  ['INMAA', 'Chennai', 'India'],
  ['INENR', 'Ennore', 'India'],
  ['INCCU', 'Kolkata', 'India'],
  ['INHAL', 'Haldia', 'India'],
  ['INVTZ', 'Visakhapatnam', 'India'],
  ['INCOK', 'Cochin', 'India'],
  ['INTUT', 'Tuticorin', 'India'],
  ['INMRM', 'Mormugao', 'India'],
  ['INNML', 'New Mangalore', 'India'],
  // ── Gulf ──────────────────────────────────────────────────────────────────────────────────
  ['AEJEA', 'Jebel Ali', 'Gulf'],
  ['AEDXB', 'Dubai', 'Gulf'],
  ['AEAUH', 'Abu Dhabi', 'Gulf'],
  ['AESHJ', 'Sharjah', 'Gulf'],
  ['AEKLF', 'Khor Fakkan', 'Gulf'],
  ['AEFJR', 'Fujairah', 'Gulf'],
  ['AERKT', 'Ras Al Khaimah', 'Gulf'],
  ['OMSOH', 'Sohar', 'Gulf'],
  ['OMSLL', 'Salalah', 'Gulf'],
  ['OMMCT', 'Muscat', 'Gulf'],
  ['OMDQM', 'Duqm', 'Gulf'],
  ['SADMM', 'Dammam', 'Gulf'],
  ['SAJUB', 'Jubail', 'Gulf'],
  ['KWKWI', 'Kuwait', 'Gulf'],
  ['QADOH', 'Doha', 'Gulf'],
  ['BHBAH', 'Bahrain', 'Gulf'],
  ['IRBND', 'Bandar Abbas', 'Gulf'],
  ['IQUQR', 'Umm Qasr', 'Gulf'],
  ['IQBSR', 'Basra', 'Gulf'],
  // ── Red Sea ───────────────────────────────────────────────────────────────────────────────
  ['SAJED', 'Jeddah', 'Red Sea'],
  ['JOAQJ', 'Aqaba', 'Red Sea'],
  ['EGSKH', 'Sokhna', 'Red Sea'],
  ['SDPZU', 'Port Sudan', 'Red Sea'],
  ['DJJIB', 'Djibouti', 'Red Sea'],
  ['ERMSW', 'Massawa', 'Red Sea'],
  ['YEADE', 'Aden', 'Red Sea'],
  // ── East Africa and Indian Ocean ──────────────────────────────────────────────────────────
  ['KEMBA', 'Mombasa', 'East Africa'],
  ['TZDAR', 'Dar es Salaam', 'East Africa'],
  ['MZMPM', 'Maputo', 'East Africa'],
  ['MZBEW', 'Beira', 'East Africa'],
  ['MGTMM', 'Toamasina', 'East Africa'],
  ['MUPLU', 'Port Louis', 'East Africa'],
  ['SOMGQ', 'Mogadishu', 'East Africa'],
  // ── Southern and West Africa ──────────────────────────────────────────────────────────────
  ['ZADUR', 'Durban', 'Southern Africa'],
  ['ZACPT', 'Cape Town', 'Southern Africa'],
  ['ZAPLZ', 'Port Elizabeth', 'Southern Africa'],
  ['NAWVB', 'Walvis Bay', 'Southern Africa'],
  ['AOLAD', 'Luanda', 'Southern Africa'],
  ['NGLOS', 'Lagos', 'West Africa'],
  ['NGAPP', 'Apapa', 'West Africa'],
  ['GHTEM', 'Tema', 'West Africa'],
  ['CIABJ', 'Abidjan', 'West Africa'],
  ['SNDKR', 'Dakar', 'West Africa'],
  ['TGLFW', 'Lome', 'West Africa'],
  ['BJCOO', 'Cotonou', 'West Africa'],
  ['CMDLA', 'Douala', 'West Africa'],
  // ── South Asia ────────────────────────────────────────────────────────────────────────────
  ['LKCMB', 'Colombo', 'South Asia'],
  ['LKHRI', 'Hambantota', 'South Asia'],
  ['PKKHI', 'Karachi', 'South Asia'],
  ['PKBQM', 'Port Qasim', 'South Asia'],
  ['BDCGP', 'Chittagong', 'South Asia'],
  ['MVMLE', 'Male', 'South Asia'],
  // ── Mediterranean and Black Sea ───────────────────────────────────────────────────────────
  ['EGPSD', 'Port Said', 'Mediterranean'],
  ['EGALY', 'Alexandria', 'Mediterranean'],
  ['EGDAM', 'Damietta', 'Mediterranean'],
  ['MAPTM', 'Tanger Med', 'Mediterranean'],
  ['MACAS', 'Casablanca', 'Mediterranean'],
  ['DZALG', 'Algiers', 'Mediterranean'],
  ['TNTUN', 'Tunis', 'Mediterranean'],
  ['LYTIP', 'Tripoli', 'Mediterranean'],
  ['ESVLC', 'Valencia', 'Mediterranean'],
  ['ESBCN', 'Barcelona', 'Mediterranean'],
  ['ESALG', 'Algeciras', 'Mediterranean'],
  ['ITGOA', 'Genoa', 'Mediterranean'],
  ['ITSPE', 'La Spezia', 'Mediterranean'],
  ['ITGIT', 'Gioia Tauro', 'Mediterranean'],
  ['ITLIV', 'Livorno', 'Mediterranean'],
  ['ITNAP', 'Naples', 'Mediterranean'],
  ['ITVCE', 'Venice', 'Mediterranean'],
  ['ITTRS', 'Trieste', 'Mediterranean'],
  ['FRMRS', 'Marseille', 'Mediterranean'],
  ['GRPIR', 'Piraeus', 'Mediterranean'],
  ['GRSKG', 'Thessaloniki', 'Mediterranean'],
  ['MTMAR', 'Marsaxlokk', 'Mediterranean'],
  ['HRRJK', 'Rijeka', 'Mediterranean'],
  ['SIKOP', 'Koper', 'Mediterranean'],
  ['TRAMB', 'Ambarli', 'Mediterranean'],
  ['TRIST', 'Istanbul', 'Mediterranean'],
  ['TRMER', 'Mersin', 'Mediterranean'],
  ['TRIZM', 'Izmir', 'Mediterranean'],
  ['CYLMS', 'Limassol', 'Mediterranean'],
  ['ILHFA', 'Haifa', 'Mediterranean'],
  ['ILASH', 'Ashdod', 'Mediterranean'],
  ['LBBEY', 'Beirut', 'Mediterranean'],
  ['ROCND', 'Constanta', 'Mediterranean'],
  ['BGVAR', 'Varna', 'Mediterranean'],
  ['UAODS', 'Odesa', 'Mediterranean'],
  // ── Europe ────────────────────────────────────────────────────────────────────────────────
  ['NLRTM', 'Rotterdam', 'Europe'],
  ['BEANR', 'Antwerp', 'Europe'],
  ['BEZEE', 'Zeebrugge', 'Europe'],
  ['DEHAM', 'Hamburg', 'Europe'],
  ['DEBRV', 'Bremerhaven', 'Europe'],
  ['GBFXT', 'Felixstowe', 'Europe'],
  ['GBSOU', 'Southampton', 'Europe'],
  ['GBLGP', 'London Gateway', 'Europe'],
  ['GBLIV', 'Liverpool', 'Europe'],
  ['GBTIL', 'Tilbury', 'Europe'],
  ['FRLEH', 'Le Havre', 'Europe'],
  ['PTLIS', 'Lisbon', 'Europe'],
  ['PTSIE', 'Sines', 'Europe'],
  ['PLGDN', 'Gdansk', 'Europe'],
  ['PLGDY', 'Gdynia', 'Europe'],
  ['SEGOT', 'Gothenburg', 'Europe'],
  ['DKAAR', 'Aarhus', 'Europe'],
  ['FIHEL', 'Helsinki', 'Europe'],
  ['NOOSL', 'Oslo', 'Europe'],
  ['LVRIX', 'Riga', 'Europe'],
  ['EETLL', 'Tallinn', 'Europe'],
  ['RULED', 'St Petersburg', 'Europe'],
  ['IEDUB', 'Dublin', 'Europe'],
  // ── South East Asia ───────────────────────────────────────────────────────────────────────
  ['SGSIN', 'Singapore', 'South East Asia'],
  ['MYPKG', 'Port Klang', 'South East Asia'],
  ['MYPEN', 'Penang', 'South East Asia'],
  ['MYTPP', 'Tanjung Pelepas', 'South East Asia'],
  ['MYPGU', 'Pasir Gudang', 'South East Asia'],
  ['THLCH', 'Laem Chabang', 'South East Asia'],
  ['THBKK', 'Bangkok', 'South East Asia'],
  ['VNSGN', 'Ho Chi Minh City', 'South East Asia'],
  ['VNHPH', 'Haiphong', 'South East Asia'],
  ['VNDAD', 'Da Nang', 'South East Asia'],
  ['IDJKT', 'Jakarta', 'South East Asia'],
  ['IDSUB', 'Surabaya', 'South East Asia'],
  ['IDSRG', 'Semarang', 'South East Asia'],
  ['PHMNL', 'Manila', 'South East Asia'],
  ['PHCEB', 'Cebu', 'South East Asia'],
  ['KHPNH', 'Phnom Penh', 'South East Asia'],
  ['KHKOS', 'Sihanoukville', 'South East Asia'],
  ['MMRGN', 'Yangon', 'South East Asia'],
  ['BNMUA', 'Muara', 'South East Asia'],
  // ── Far East ──────────────────────────────────────────────────────────────────────────────
  ['CNSHA', 'Shanghai', 'Far East'],
  ['CNNGB', 'Ningbo', 'Far East'],
  ['CNSZX', 'Shenzhen', 'Far East'],
  ['CNYTN', 'Yantian', 'Far East'],
  ['CNSHK', 'Shekou', 'Far East'],
  ['CNCAN', 'Guangzhou', 'Far East'],
  ['CNNSA', 'Nansha', 'Far East'],
  ['CNTAO', 'Qingdao', 'Far East'],
  ['CNTXG', 'Tianjin', 'Far East'],
  ['CNDLC', 'Dalian', 'Far East'],
  ['CNXMN', 'Xiamen', 'Far East'],
  ['CNFOC', 'Fuzhou', 'Far East'],
  ['CNLYG', 'Lianyungang', 'Far East'],
  ['CNNKG', 'Nanjing', 'Far East'],
  ['HKHKG', 'Hong Kong', 'Far East'],
  ['TWKHH', 'Kaohsiung', 'Far East'],
  ['TWKEL', 'Keelung', 'Far East'],
  ['KRPUS', 'Busan', 'Far East'],
  ['KRINC', 'Incheon', 'Far East'],
  ['JPTYO', 'Tokyo', 'Far East'],
  ['JPYOK', 'Yokohama', 'Far East'],
  ['JPUKB', 'Kobe', 'Far East'],
  ['JPOSA', 'Osaka', 'Far East'],
  ['JPNGO', 'Nagoya', 'Far East'],
  ['JPHKT', 'Hakata', 'Far East'],
  // ── USA and Canada ────────────────────────────────────────────────────────────────────────
  ['USNYC', 'New York', 'USA'],
  ['USEWR', 'Newark', 'USA'],
  ['USSAV', 'Savannah', 'USA'],
  ['USCHS', 'Charleston', 'USA'],
  ['USORF', 'Norfolk', 'USA'],
  ['USBAL', 'Baltimore', 'USA'],
  ['USMIA', 'Miami', 'USA'],
  ['USJAX', 'Jacksonville', 'USA'],
  ['USHOU', 'Houston', 'USA'],
  ['USMSY', 'New Orleans', 'USA'],
  ['USLAX', 'Los Angeles', 'USA'],
  ['USLGB', 'Long Beach', 'USA'],
  ['USOAK', 'Oakland', 'USA'],
  ['USSEA', 'Seattle', 'USA'],
  ['USTIW', 'Tacoma', 'USA'],
  ['USPDX', 'Portland', 'USA'],
  ['USBOS', 'Boston', 'USA'],
  ['USPHL', 'Philadelphia', 'USA'],
  ['CAVAN', 'Vancouver', 'Canada'],
  ['CAMTR', 'Montreal', 'Canada'],
  ['CAHAL', 'Halifax', 'Canada'],
  ['CAPRR', 'Prince Rupert', 'Canada'],
  // ── South America ─────────────────────────────────────────────────────────────────────────
  ['BRSSZ', 'Santos', 'South America'],
  ['BRRIO', 'Rio de Janeiro', 'South America'],
  ['BRPNG', 'Paranagua', 'South America'],
  ['BRITJ', 'Itajai', 'South America'],
  ['BRNVT', 'Navegantes', 'South America'],
  ['BRSSA', 'Salvador', 'South America'],
  ['ARBUE', 'Buenos Aires', 'South America'],
  ['UYMVD', 'Montevideo', 'South America'],
  ['CLVAP', 'Valparaiso', 'South America'],
  ['CLSAI', 'San Antonio', 'South America'],
  ['PECLL', 'Callao', 'South America'],
  ['COCTG', 'Cartagena', 'South America'],
  ['COBUN', 'Buenaventura', 'South America'],
  ['ECGYE', 'Guayaquil', 'South America'],
  ['VELAG', 'La Guaira', 'South America'],
  // ── Central America and Caribbean ─────────────────────────────────────────────────────────
  ['PABLB', 'Balboa', 'Central America & Caribbean'],
  ['PAONX', 'Colon', 'Central America & Caribbean'],
  ['PAMIT', 'Manzanillo (Panama)', 'Central America & Caribbean'],
  ['MXVER', 'Veracruz', 'Central America & Caribbean'],
  ['MXZLO', 'Manzanillo (Mexico)', 'Central America & Caribbean'],
  ['MXLZC', 'Lazaro Cardenas', 'Central America & Caribbean'],
  ['JMKIN', 'Kingston', 'Central America & Caribbean'],
  ['DOCAU', 'Caucedo', 'Central America & Caribbean'],
  // ── Oceania ───────────────────────────────────────────────────────────────────────────────
  ['AUSYD', 'Sydney', 'Oceania'],
  ['AUMEL', 'Melbourne', 'Oceania'],
  ['AUBNE', 'Brisbane', 'Oceania'],
  ['AUFRE', 'Fremantle', 'Oceania'],
  ['AUADL', 'Adelaide', 'Oceania'],
  ['NZAKL', 'Auckland', 'Oceania'],
  ['NZTRG', 'Tauranga', 'Oceania'],
];

/** [country code, name, region, kind, code]: places whose code is not certain, ICDs and CFS. */
type PlainRow = [string, string, string, PortKind, string?];

const PLAIN: PlainRow[] = [
  // India: seaports without a certain code (blank code on purpose; add it in Settings > Ports if needed)
  ['IN', 'Kattupalli', 'India', 'Seaport'],
  ['IN', 'Krishnapatnam', 'India', 'Seaport'],
  ['IN', 'Gangavaram', 'India', 'Seaport'],
  ['IN', 'Kakinada', 'India', 'Seaport'],
  ['IN', 'Paradip', 'India', 'Seaport'],
  ['IN', 'Dhamra', 'India', 'Seaport'],
  ['IN', 'Vizhinjam', 'India', 'Seaport'],
  ['IN', 'Porbandar', 'India', 'Seaport'],
  ['IN', 'Karaikal', 'India', 'Seaport'],
  ['IN', 'Karwar', 'India', 'Seaport'],
  ['IN', 'Sikka', 'India', 'Seaport'],
  ['IN', 'Vadinar', 'India', 'Seaport'],
  ['IN', 'Okha', 'India', 'Seaport'],
  ['IN', 'Mandvi', 'India', 'Seaport'],
  ['IN', 'Navlakhi', 'India', 'Seaport'],
  ['IN', 'Bhavnagar', 'India', 'Seaport'],
  ['IN', 'Jaigarh', 'India', 'Seaport'],
  // India: inland container depots (code = the city's UN/LOCODE where that is certain)
  ['IN', 'ICD Ahmedabad (Khodiyar)', 'India', 'ICD', 'INAMD'],
  ['IN', 'ICD Tughlakabad (New Delhi)', 'India', 'ICD', 'INTKD'],
  ['IN', 'ICD Patparganj (Delhi)', 'India', 'ICD', 'INPPG'],
  ['IN', 'ICD Dadri (Greater Noida)', 'India', 'ICD'],
  ['IN', 'ICD Ludhiana (Dhandari Kalan)', 'India', 'ICD', 'INLUH'],
  ['IN', 'ICD Kanpur (Panki)', 'India', 'ICD', 'INKNU'],
  ['IN', 'ICD Jaipur', 'India', 'ICD', 'INJAI'],
  ['IN', 'ICD Jodhpur (Thar Dry Port)', 'India', 'ICD', 'INJDH'],
  ['IN', 'ICD Bengaluru (Whitefield)', 'India', 'ICD', 'INBLR'],
  ['IN', 'ICD Hyderabad (Sanathnagar)', 'India', 'ICD', 'INHYD'],
  ['IN', 'ICD Nagpur (Khapri)', 'India', 'ICD', 'INNAG'],
  ['IN', 'ICD Pune (Dighi)', 'India', 'ICD', 'INPNQ'],
  ['IN', 'ICD Coimbatore (Irugur)', 'India', 'ICD', 'INCBE'],
  ['IN', 'ICD Surat (Sachin)', 'India', 'ICD', 'INSUT'],
  ['IN', 'ICD Vadodara (Dashrath)', 'India', 'ICD'],
  ['IN', 'ICD Pithampur (Indore)', 'India', 'ICD'],
  ['IN', 'ICD Garhi Harsaru (Gurugram)', 'India', 'ICD'],
  ['IN', 'ICD Sonepat (Kundli)', 'India', 'ICD'],
  ['IN', 'ICD Viramgam', 'India', 'ICD'],
  ['IN', 'ICD Rewari', 'India', 'ICD'],
  // India: container freight stations at the ports (no UN/LOCODE exists for a CFS)
  ['IN', 'Mundra CFS', 'India', 'CFS'],
  ['IN', 'Kandla CFS', 'India', 'CFS'],
  ['IN', 'Nhava Sheva CFS', 'India', 'CFS'],
  ['IN', 'Pipavav CFS', 'India', 'CFS'],
  ['IN', 'Hazira CFS', 'India', 'CFS'],
  ['IN', 'Chennai CFS', 'India', 'CFS'],
  ['IN', 'Kolkata CFS', 'India', 'CFS'],
  ['IN', 'Visakhapatnam CFS', 'India', 'CFS'],
  ['IN', 'Cochin CFS', 'India', 'CFS'],
  ['IN', 'Tuticorin CFS', 'India', 'CFS'],
  // Abroad: a few inland / dry ports whose code is not certain
  ['AE', 'Khalifa Port', 'Gulf', 'Seaport'],
  ['VN', 'Cai Mep', 'South East Asia', 'Seaport'],
];


/** Other names people type when they search. */
const ALIASES: Record<string, string> = {
  INIXY: 'Deendayal Port Trust Kandla', INNSA: 'JNPT Jawaharlal Nehru Port Nhava Sheva Navi Mumbai', INBOM: 'Bombay',
  INENR: 'Kamarajar Port Ennore', INVTZ: 'Vizag Vishakhapatnam', INCOK: 'Kochi Vallarpadam ICTT', INTUT: 'VOC Port V.O. Chidambaranar Thoothukudi',
  INMRM: 'Goa Marmagao', INNML: 'Mangalore', INCCU: 'Calcutta Syama Prasad Mookerjee Port', INMAA: 'Madras',
  AEDXB: 'Port Rashid Mina Rashid', EGSKH: 'Ain Sokhna', ZAPLZ: 'Gqeberha', NGAPP: 'Lagos Apapa', TRAMB: 'Istanbul', CNTXG: 'Xingang Tianjin',
  JPHKT: 'Fukuoka', USPDX: 'Oregon', CLSAI: 'Chile', COCTG: 'Colombia', LYTIP: 'Libya', VNSGN: 'Saigon Cat Lai', IDJKT: 'Tanjung Priok',
  MYPKG: 'Klang Westports Northport', GBLGP: 'DP World London Gateway', NLRTM: 'Maasvlakte', DEHAM: 'Altenwerder', USLAX: 'LA', USLGB: 'LB',
  USNYC: 'NY New York New Jersey', CNSZX: 'Shekou Chiwan', LKCMB: 'Colombo South Asia Gateway', MXZLO: 'Mexico',
};

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function kindOfCoded(code: string, name: string): PortKind {
  void code; void name;
  return 'Seaport';
}

export const PORT_CATALOG: PortEntry[] = [
  ...CODED.map(([code, name, region]): PortEntry => ({
    id: code,
    code,
    name,
    country: COUNTRY_NAMES[code.slice(0, 2)] || code.slice(0, 2),
    countryCode: code.slice(0, 2),
    region,
    kind: kindOfCoded(code, name),
    ...(ALIASES[code] ? { aka: ALIASES[code] } : {}),
  })),
  ...PLAIN.map(([cc, name, region, kind, code]): PortEntry => ({
    id: code ? `${code}-${slug(name)}` : `${cc}-${slug(name)}`,
    code: code || '',
    name,
    country: COUNTRY_NAMES[cc] || cc,
    countryCode: cc,
    region,
    kind,
  })),
];
