// What riders call a station when it isn't in its name, old halte names included. Lowercase. Only
// names for the station itself; places nearby (GBK, Kokas) belong to POI search.

const ALIASES: Record<string, readonly string[]> = {
  'APCGK-SHIA': ['bandara soetta', 'cgk', 'soetta'],
  'KCI-BST': ['bandara soetta', 'cgk', 'soetta'],
  'KCI-JAKK': ['kota tua', 'kotu', 'beos'],
  'KCI-MGB': ['mabes'],
  'KCI-PSM': ['pasming'],
  'KCI-PSMB': ['pasmingbar'],
  'KCI-DP': ['stadela'],
  'KCI-DPB': ['stadebar', 'debar'],
  'KCI-THB': ['tanabang', 'tenabang'],
  'LRTJBDB-DKA': ['dukat', 'dutas'],
  // Whoosh leaves from here
  'LRTJBDB-HAL': ['whoosh', 'kcic'],
  'LRTJBDB-TMI': ['taman mini'],
  'MRTJ-BHI': ['bunderan hi'],
  'MRTJ-BLA': ['bloka'],
  'MRTJ-BLM': ['blokm'],
  'MRTJ-BNH': ['benhil'],
  'MRTJ-DKA': ['dukat', 'dutas'],
  'MRTJ-LBB': ['lebul'],
  // Petukangan D'MASIV
  'TJ-H00001P': ['petukangan utara', 'adam malik', 'budi luhur', 'bl'],
  // Senen Raya
  'TJ-H00005P': ['atrium'],
  'TJ-H00010P': ['benhil'],
  // Cawang Cililitan
  'TJ-H00013P': ['bkn'],
  'TJ-H00014P': ['blokm'],
  'TJ-H00022P': ['bunderan hi'],
  // Cawang Baru
  'TJ-H00028P': ['cawang otista', 'otista'],
  // Cawang Sentral
  'TJ-H00030P': ['cawang uki', 'cawsen'],
  // Petamburan
  'TJ-H00036C': ['slipi petamburan'],
  // Kuningan
  'TJ-H00043P': ['departemen kesehatan', 'depkes'],
  'TJ-H00047P': ['dukat', 'dutas'],
  'TJ-H00049P': ['durtig'],
  // Senayan Bank Jakarta
  'TJ-H00067P': ['sbj', 'senayan jcc'],
  // Rasuna Said
  'TJ-H00069P': ['gor soemantri', 'gor sumantri'],
  // Damai
  'TJ-H00077P': ['indosiar'],
  // Simpang Kuningan
  'TJ-H00113P': ['kuningan barat', 'kunbar'],
  // Underpass Kuningan
  'TJ-H00115P': ['kuningan timur', 'kuntim'],
  // Flyover Kuningan
  'TJ-H00118P': ['latuharhary', 'latuharhari'],
  // Widya Chandra Telkomsel
  'TJ-H00120S': ['lipi', 'gatot subroto lipi'],
  'TJ-H00122P': ['lebul'],
  // Monumen Nasional
  'TJ-H00131P': ['monas'],
  // Museum Sejarah Jakarta
  'TJ-H00132P': ['museum fatahillah'],
  // Taman Sari
  'TJ-H00133P': ['olimo'],
  'TJ-H00184P': ['pulogadung', 'pulgad'],
  // Kota Bambu
  'TJ-H00204S': ['rs harapan kita', 'harkit'],
  // Paseban
  'TJ-H00205P': ['carolus'],
  // Tanjung Duren
  'TJ-H00210S': ['s parman podomoro city', 'sparman'],
  // Kemanggisan
  'TJ-H00220S': ['slipi kemanggisan'],
  // Tegal Mampang
  'TJ-H00246P': ['tendean'],
  // Rawamangun
  'TJ-H00254P': ['unj'],
  // Jakarta International Stadium
  'TJ-H00273P': ['jis'],
  'TJ-H00275P': ['kota tua', 'kotu'],
  // Cawang
  'TJ-H00276P': ['bnn'],
  'TJ-H00281P': ['mabes'],
  // Galunggung
  'TJ-H00283P': ['dukuh atas 2', 'dukat', 'dutas']
}

const SHORT_FORMS: [RegExp, readonly string[]][] = [
  [/\bpasar\b/, ['ps']],
  [/\bkampung\b/, ['kp']],
  [/\btanjung\b/, ['tj', 'tg']],
  [/\btanah\b/, ['tn']],
  [/\buniversitas\b/, ['univ']]
]

/** Nicknames for a station, and its name with short forms: `ps senen`, `tj priok`. */
export function searchAliases(id: string, name: string): string[] {
  const lowercased = name.toLowerCase()
  return [
    ...(ALIASES[id] ?? []),
    ...SHORT_FORMS.flatMap(([word, shorts]) => (word.test(lowercased) ? shorts.map(short => lowercased.replace(word, short)) : []))
  ]
}
