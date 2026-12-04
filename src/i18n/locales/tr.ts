import type { TranslationTree } from '../types';
import { TR_LEVEL_NAMES, levelNameTree } from './levelNames';

/**
 * Turkish dictionary.
 *
 * The original in-game Turkish copy; keys mirror `en.ts` exactly.
 */
export const tr: TranslationTree = {
  app: {
    name: 'Master Parking',
    canvasAria: '3D park sahnesi',
  },
  common: {
    ok: 'Tamam',
    close: 'Kapat',
    on: 'AÇIK',
    off: 'KAPALI',
    back: 'Geri',
  },
  level: {
    title: 'Bölüm {n}',
    remaining: {
      one: '{n} bölüm kaldı',
      other: '{n} bölüm kaldı',
    },
    ...levelNameTree(TR_LEVEL_NAMES),
  },
  hud: {
    level: 'Bölüm {n}/{total}',
    title: 'Bölüm {n}/{total}{name}',
    menu: '☰ Menü',
    stars: '{n}',
    time: '{seconds} sn',
    camera: 'Kamera',
    cameraAria: 'Kamera modunu değiştir',
    cameraAriaWithMode: 'Kamera modu: {mode}. Değiştirmek için dokun.',
  },
  menu: {
    title: 'Master Parking',
    tabs: {
      levels: 'Bölümler',
      garage: 'Garaj',
      settings: 'Ayarlar',
    },
    close: 'Menüyü kapat',
    closeAria: 'Menüyü kapat',
    home: '‹ Ana ekran',
    homeAria: 'Ana ekrana dön',
    headings: {
      levels: 'Bölüm Seç',
      garage: 'Garaj',
      settings: 'Ayarlar',
    },
  },
  welcome: {
    eyebrow: 'PARK SİMÜLATÖRÜ',
    title: 'Master Parking',
    // Brand wordmark: identical in every language.
    wordmarkLead: 'Master ',
    wordmarkAccent: 'Parking',
    wordmarkTail: ' 3D',
    message: 'Hoş geldin!',
    subtitle: 'Bölüm seç, aracı park et, yıldız kazan.',
    play: 'Oyuna Gir',
    playAria: 'Oyunu başlat',
    settings: 'Ayarlar',
    loading: 'Yükleniyor…',
    exit: 'Çıkış',
    exitAria: 'Oyundan çık',
    exitTitle: 'Çıkmak istiyor musun?',
    exitText: 'Dilediğin zaman geri dönebilirsin — ilerlemen ve yıldızların kayıtlı.',
    exitCancel: 'Oynamaya devam',
    exitConfirm: 'Çık',
    thanksTitle: 'Teşekkürler, görüşürüz!',
    thanksText: 'Tarayıcı sekmenin kendi kendine kapanmasına izin vermiyor. Sekmeyi şimdi kapatabilir ya da oyuna geri dönebilirsin.',
    playAgain: 'Tekrar oyna',
  },
  levels: {
    hint: 'Bir bölümü bitirince sıradaki açılır (en az 1 yıldız). Yıldızlar en iyi derecene göre saklanır.',
  },
  garage: {
    hint: 'Tüm araçlar açık. Oklarla veya kaydırarak gez, rengi seç, SEÇ butonuna bas. Seçim cihazda saklanır ve bir sonraki bölümde geçerli olur.',
    dragHint: 'sürükle: döndür',
    colorsAria: 'Renk',
    colorAria: 'renk {color}',
    prevAria: 'Önceki araç',
    nextAria: 'Sonraki araç',
    select: 'SEÇ',
    selected: 'SEÇİLİ',
    meta: '{length} m uzunluk · {width} m genişlik · {feel}',
  },
  settings: {
    muted: 'Ses',
    mutedHint: 'Tüm sesleri kapat / aç',
    volume: 'Ses seviyesi',
    volumeHint: 'Ana ses düzeyi',
    quality: 'Yüksek kalite',
    qualityHint: 'Daha iyi görüntü, daha çok ısınma',
    shadows: 'Gölgeler',
    shadowsHint: 'Mobilde kapalı önerilir',
    fog: 'Sis / atmosfer',
    fogHint: 'Mesafe sisi (daha yoğun hava)',
    reducedMotion: 'Hareketi azalt',
    reducedMotionHint: 'Kamera sarsıntısını azaltır',
    highContrast: 'Yüksek kontrast',
    highContrastHint: 'Arayüz kenarlıklarını belirginleştirir',
    vibration: 'Titreşim',
    vibrationHint: 'Destekleyen cihazlarda geri bildirim',
    reset: 'Ayarları sıfırla',
    offline: 'Ayarlar cihazda saklanır (offline).',
    language: 'Dil',
    languageHint: 'Arayüz dili',
  },
  crash: {
    generic: 'ÇARPTIN!',
    wall: 'Bariyere çarptın!',
    cone: 'Trafik dubasına çarptın!',
    vehicle: 'Araçla çarpıştın!',
  },
  banner: {
    allDone: 'Tüm bölümler tamamlandı! 🎉',
    levelComplete:
      'Bölüm {index} tamam! {stars} yıldız · {seconds}s — sıradaki bölüm yükleniyor…',
  },
  road: {
    stuckHint: 'Sıkıştın, ters yöne git',
  },
  controls: {
    steerAria: 'Direksiyon',
    hornAria: 'Korna',
    horn: 'KORNA',
    dragHint: 'sürükle',
    brake: 'FREN',
    gas: 'GAZ',
    gearAria: 'Vites {gear}',
    gearStopToast: 'Önce dur',
  },
  orientation: {
    title: 'Cihazı yatay çevirin',
    text: 'Master Parking yatay oynanır. Telefonu yana çevirdiğinizde oyun kaldığı yerden devam eder.',
    allowPortrait: 'Yine de dikey oyna',
  },
  boot: {
    containerMissing: 'Hata: sahne kapsayıcısı bulunamadı',
    loadFailed: 'Sahne yüklenemedi',
  },
  cameraModes: {
    follow: 'Takip kamerası',
    topOverview: 'Kuş bakışı · genel',
    topCarRelative: 'Kuş bakışı · araç yönlü',
    isometric: 'İzometrik',
  },
  vehicle: {
    sport: { name: 'Spor Coupe', feel: 'Çok hızlı · keskin direksiyon' },
    compact: { name: 'Kompakt Sedan', feel: 'Dengeli · kolay park' },
    suv4: { name: '4 Kapı SUV', feel: 'Geniş · orta çeviklik' },
    suv2: { name: '2 Kapı Arazi', feel: 'Kısa · çevik dönüş' },
    pickup: { name: 'Kampüs Pickup', feel: 'Ağır · geniş gövde' },
    truck: { name: 'Kargo Kamyonu', feel: 'En uzun · yavaş dönüş' },
  },
};
