import type { TranslationTree } from '../types';
import { levelNameTree } from './levelNames';

/**
 * German dictionary.
 *
 * Keys mirror `en.ts` exactly (pinned by `dictionaries.test.ts`). Style:
 * short, neutral game-UI German — imperative on buttons ("Spielen",
 * "Weiter"), informal "du" in sentences, no formal "Sie".
 * Parking vocabulary: "Einparken", "Parklücke", "Rückwärtsgang".
 */

/** Level titles (50), short enough to fit the level grid and the HUD pill. */
const DE_LEVEL_NAMES: readonly string[] = [
  'Erste Schritte', // 1
  'Rechts heran', // 2
  'Einkaufszentrum', // 3
  'Parallel parken', // 4
  'Rückwärtsgang', // 5
  'S-Kurve', // 6
  'Diagonale', // 7
  'Wende', // 8
  'Slalom', // 9
  'Achtung Verkehr!', // 10
  'Kreuzung', // 11
  'Enge Lücke', // 12
  'Volle Kreuzung', // 13
  'Enger Parkplatz', // 14
  'Parallel-Profi', // 15
  'Toter Winkel', // 16
  'Stadtmitte', // 17
  'Eckenjagd', // 18
  'Berufsverkehr', // 19
  'Spirale', // 20
  'Enge Straße', // 21
  'Pylonen-Slalom', // 22
  'Parkhaus', // 23
  'Insel-Kreuzung', // 24
  'Nebenstraße', // 25
  'Doppel-Parallel', // 26
  'Labyrinth', // 27
  'Stadtverkehr', // 28
  'Profi-Prüfung', // 29
  'Großes Finale', // 30
  'Doppelreihe', // 31
  'Enge Ecke', // 32
  'Kreuzung II', // 33
  'Dichte Kreuzung', // 34
  'Spiral-Garage', // 35
  'Schlangengasse', // 36
  'Eng parallel', // 37
  'Nadelöhr', // 38
  'Ringstraße', // 39
  'Bremsschwelle', // 40
  'Park-Labyrinth', // 41
  'Sackgasse', // 42
  'Doppel-Kreuzung', // 43
  'Zentralplatz', // 44
  'Parallel-Profi II', // 45
  'Säulen-Garage', // 46
  'Kegel-Labyrinth', // 47
  'Volle Allee', // 48
  'Abschlussprüfung', // 49
  'Legenden-Finale', // 50
];

export const de: TranslationTree = {
  app: {
    name: 'Master Parking',
    canvasAria: '3D-Parkszene',
  },
  common: {
    ok: 'OK',
    close: 'Schließen',
    on: 'AN',
    off: 'AUS',
    back: 'Zurück',
  },
  level: {
    title: 'Level {n}',
    remaining: {
      one: '{n} Level übrig',
      other: '{n} Level übrig',
    },
    ...levelNameTree(DE_LEVEL_NAMES),
  },
  hud: {
    level: 'Level {n}/{total}',
    title: 'Level {n}/{total}{name}',
    menu: '☰ Menü',
    stars: '{n}',
    time: '{seconds} s',
    camera: 'Kamera',
    cameraAria: 'Kameramodus wechseln',
    cameraAriaWithMode: 'Kameramodus: {mode}. Zum Wechseln tippen.',
  },
  menu: {
    title: 'Master Parking',
    tabs: {
      levels: 'Level',
      garage: 'Garage',
      settings: 'Einstellungen',
    },
    close: 'Menü schließen',
    closeAria: 'Menü schließen',
    home: '‹ Start',
    homeAria: 'Zurück zum Startbildschirm',
    headings: {
      levels: 'Level wählen',
      garage: 'Garage',
      settings: 'Einstellungen',
    },
  },
  welcome: {
    eyebrow: 'EINPARK-SIMULATOR',
    title: 'Master Parking',
    wordmarkLead: 'Master ',
    wordmarkAccent: 'Parking',
    wordmarkTail: ' 3D',
    message: 'Willkommen!',
    subtitle: 'Level wählen, einparken, Sterne sammeln.',
    play: 'Spielen',
    playAria: 'Spiel starten',
    settings: 'Einstellungen',
    loading: 'Lädt…',
    exit: 'Beenden',
    exitAria: 'Spiel beenden',
    exitTitle: 'Spiel beenden?',
    exitText: 'Du kannst jederzeit zurückkommen – Fortschritt und Sterne bleiben gespeichert.',
    exitCancel: 'Weiterspielen',
    exitConfirm: 'Beenden',
    thanksTitle: 'Danke fürs Spielen!',
    thanksText:
      'Der Browser erlaubt kein automatisches Schließen des Tabs. Schließe ihn einfach selbst – oder spring zurück ins Spiel.',
    playAgain: 'Nochmal spielen',
  },
  levels: {
    hint: 'Das nächste Level wird frei, sobald du eins abschließt (mind. 1 Stern). Sterne kommen aus deiner besten Runde.',
  },
  garage: {
    hint: 'Alle Autos sind frei. Mit Pfeilen oder Wischen blättern, Farbe wählen, dann WÄHLEN tippen. Die Wahl bleibt auf diesem Gerät gespeichert.',
    dragHint: 'ziehen: drehen',
    colorsAria: 'Farbe',
    colorAria: 'Farbe {color}',
    prevAria: 'Vorheriges Auto',
    nextAria: 'Nächstes Auto',
    select: 'WÄHLEN',
    selected: 'GEWÄHLT',
    meta: '{length} m lang · {width} m breit · {feel}',
  },
  settings: {
    muted: 'Ton',
    mutedHint: 'Alle Töne stummschalten',
    volume: 'Lautstärke',
    volumeHint: 'Gesamtlautstärke',
    quality: 'Hohe Qualität',
    qualityHint: 'Bessere Grafik, mehr Wärme',
    shadows: 'Schatten',
    shadowsHint: 'Auf dem Handy besser aus',
    fog: 'Nebel / Atmosphäre',
    fogHint: 'Sichtnebel (dichtere Luft)',
    reducedMotion: 'Bewegung reduzieren',
    reducedMotionHint: 'Mildert Kamerawackeln',
    highContrast: 'Hoher Kontrast',
    highContrastHint: 'Hebt Ränder der Oberfläche hervor',
    vibration: 'Vibration',
    vibrationHint: 'Haptik, wenn verfügbar',
    reset: 'Einstellungen zurücksetzen',
    offline: 'Einstellungen werden auf diesem Gerät gespeichert (offline).',
    language: 'Sprache',
    languageHint: 'Sprache der Oberfläche',
  },
  crash: {
    generic: 'CRASH!',
    wall: 'Absperrung getroffen!',
    cone: 'Pylon getroffen!',
    vehicle: 'Auto getroffen!',
  },
  banner: {
    allDone: 'Alle Level geschafft! 🎉',
    levelComplete:
      'Level {index} geschafft! {stars} Sterne · {seconds}s – nächstes Level lädt…',
  },
  road: {
    stuckHint: 'Festgefahren – setz anders zurück',
  },
  controls: {
    steerAria: 'Lenkung',
    hornAria: 'Hupe',
    horn: 'HUPE',
    dragHint: 'ziehen',
    brake: 'BREMSE',
    gas: 'GAS',
    gearAria: 'Gang {gear}',
    gearStopToast: 'Erst anhalten',
  },
  orientation: {
    title: 'Gerät drehen',
    text: 'Master Parking wird im Querformat gespielt. Dreh dein Handy zur Seite – das Spiel läuft dann an derselben Stelle weiter.',
    allowPortrait: 'Trotzdem hochkant spielen',
  },
  boot: {
    containerMissing: 'Fehler: Szenen-Container nicht gefunden',
    loadFailed: 'Szene konnte nicht geladen werden',
  },
  cameraModes: {
    follow: 'Verfolgerkamera',
    topOverview: 'Draufsicht · gesamt',
    topCarRelative: 'Draufsicht · am Auto',
    isometric: 'Isometrisch',
  },
  vehicle: {
    sport: { name: 'Sportcoupé', feel: 'Sehr schnell · direktes Lenken' },
    compact: { name: 'Kompakt-Limousine', feel: 'Ausgewogen · leicht einparken' },
    suv4: { name: '4-Türer-SUV', feel: 'Groß · mittel beweglich' },
    suv2: { name: '2-Türer-Offroad', feel: 'Kurz · wendig' },
    pickup: { name: 'Campus-Pickup', feel: 'Schwer · breit' },
    truck: { name: 'Fracht-Lkw', feel: 'Sehr lang · träge' },
  },
};
