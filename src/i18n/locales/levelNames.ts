/**
 * Level titles (50) in English and Turkish.
 *
 * `levelsData.ts` keeps only `nameKey: "level.<n>.name"`; the copy lives here.
 */

export const EN_LEVEL_NAMES: readonly string[] = [
  'First Steps', // 1
  'Pull Right', // 2
  'Mall Parking', // 3
  'Parallel Park', // 4
  'Reverse Maneuver', // 5
  'S-Bend', // 6
  'Diagonal Layout', // 7
  'U-Turn', // 8
  'Slalom Course', // 9
  'Mind the Traffic!', // 10
  'Crossroads', // 11
  'Tight Pocket', // 12
  'Busy Crossroads', // 13
  'Cramped Lot', // 14
  'Pro Parallel', // 15
  'Blind Spot', // 16
  'City Center', // 17
  'Corner Clash', // 18
  'Rush Hour', // 19
  'Spiral Lot', // 20
  'Narrow Street', // 21
  'Cone Zigzag', // 22
  'Indoor Lot', // 23
  'Island Junction', // 24
  'Side Street', // 25
  'Double Parallel', // 26
  'Maze', // 27
  'City Traffic', // 28
  'Pro Test', // 29
  'Grand Finale', // 30
  'Double Row', // 31
  'Tight Corner', // 32
  'Crossroads II', // 33
  'Crowded Crossroads', // 34
  'Spiral Garage', // 35
  'Snake Alley', // 36
  'Tight Parallel', // 37
  'Eye of the Needle', // 38
  'Ring Road', // 39
  'Speed Bump', // 40
  'Parking Maze', // 41
  'Dead End', // 42
  'Twin Crossroads', // 43
  'Central Square', // 44
  'Pro Parallel II', // 45
  'Pillar Garage', // 46
  'Cone Maze', // 47
  'Crowded Avenue', // 48
  'Final Exam', // 49
  'Legend Finale', // 50
];

export const TR_LEVEL_NAMES: readonly string[] = [
  'İlk Adım',
  'Sağa Yanaş',
  'AVM Otoparkı',
  'Paralel Park',
  'Geri Manevra',
  'S-Virajı',
  'Çapraz Düzen',
  'U-Dönüşü',
  'Slalom Parkuru',
  'Dikkat Trafik!',
  'Kavşak',
  'Dar Cep',
  'Yoğun Kavşak',
  'Sıkışık Otopark',
  'Usta Paralel',
  'Kör Nokta',
  'Şehir Merkezi',
  'Köşe Kapmaca',
  'Yoğun Saat',
  'Sarmal Otopark',
  'Dar Sokak',
  'Zigzag Duba',
  'Kapalı Otopark',
  'Ada Kavşağı',
  'Ara Sokak',
  'Çifte Paralel',
  'Labirent',
  'Şehir Trafiği',
  'Usta Sınavı',
  'Büyük Final',
  'Çift Sıra',
  'Dar Köşe',
  'Kavşak II',
  'Kalabalık Kavşak',
  'Spiral Garaj',
  'Yılan Sokak',
  'Sıkı Paralel',
  'İğne Deliği',
  'Çevre Yolu',
  'Hız Kesici',
  'Otopark Labirenti',
  'Çıkmaz Sokak',
  'Çifte Kavşak',
  'Merkez Meydan',
  'Usta Paralel II',
  'Kolonlu Garaj',
  'Duba Labirenti',
  'Kalabalık Cadde',
  'Son Sınav',
  'Efsane Final',
];

/** `{ '1': 'First Steps', … }` for one language. */
export function levelNameTree(names: readonly string[]): Record<string, { name: string }> {
  return Object.fromEntries(names.map((name, index) => [String(index + 1), { name }]));
}
