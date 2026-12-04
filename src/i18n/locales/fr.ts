import type { TranslationTree } from '../types';
import { levelNameTree } from './levelNames';

/**
 * French dictionary.
 *
 * Keys mirror `en.ts` exactly (pinned by `dictionaries.test.ts`).
 *
 * TYPOGRAPHY: French puts a space before `:` `;` `!` `?` and inside « ». Those
 * spaces are NARROW NO-BREAK SPACE (U+202F) here (NON-BREAKING SPACE U+00A0
 * before `%`), so a value never wraps with the punctuation orphaned on the
 * next line.
 *
 * Style: short, neutral game UI — infinitive on buttons ("Jouer",
 * "Continuer", "Quitter"), informal "tu" in sentences, no formal "vous".
 * Parking vocabulary: "Créneau" (parallel), "bataille" (perpendicular),
 * "marche arrière" (reverse).
 */

/** Level titles (50), short enough for the grid cell and the HUD pill. */
const FR_LEVEL_NAMES: readonly string[] = [
  'Premiers pas', // 1
  'Serre à droite', // 2
  'Parking du centre', // 3
  'Créneau', // 4
  'Marche arrière', // 5
  'Virage en S', // 6
  'En biais', // 7
  'Demi-tour', // 8
  'Slalom', // 9
  'Attention trafic\u202F!', // 10
  'Carrefour', // 11
  'Place étroite', // 12
  'Carrefour chargé', // 13
  'Parking bondé', // 14
  'Créneau pro', // 15
  'Angle mort', // 16
  'Centre-ville', // 17
  'Choc d’angle', // 18
  'Heure de pointe', // 19
  'Spirale', // 20
  'Rue étroite', // 21
  'Zigzag de cônes', // 22
  'Parking couvert', // 23
  'Carrefour îlot', // 24
  'Rue latérale', // 25
  'Double créneau', // 26
  'Labyrinthe', // 27
  'Trafic urbain', // 28
  'Épreuve pro', // 29
  'Grande finale', // 30
  'Double rangée', // 31
  'Virage serré', // 32
  'Carrefour II', // 33
  'Carrefour dense', // 34
  'Garage spirale', // 35
  'Ruelle sinueuse', // 36
  'Créneau serré', // 37
  'Trou de souris', // 38
  'Périphérique', // 39
  'Ralentisseur', // 40
  'Labyrinthe parking', // 41
  'Impasse', // 42
  'Double carrefour', // 43
  'Place centrale', // 44
  'Créneau pro II', // 45
  'Garage à piliers', // 46
  'Labyrinthe de cônes', // 47
  'Avenue bondée', // 48
  'Examen final', // 49
  'Finale légendaire', // 50
];

export const fr: TranslationTree = {
  app: {
    name: 'Master Parking',
    canvasAria: 'Scène de parking 3D',
  },
  common: {
    ok: 'OK',
    close: 'Fermer',
    on: 'OUI',
    off: 'NON',
    back: 'Retour',
  },
  level: {
    title: 'Niveau {n}',
    remaining: {
      one: '{n} niveau restant',
      other: '{n} niveaux restants',
    },
    ...levelNameTree(FR_LEVEL_NAMES),
  },
  hud: {
    level: 'Niveau {n}/{total}',
    title: 'Niveau {n}/{total}{name}',
    menu: '☰ Menu',
    stars: '{n}',
    time: '{seconds} s',
    camera: 'Caméra',
    cameraAria: 'Changer de caméra',
    cameraAriaWithMode: 'Caméra\u202F: {mode}. Touche pour changer.',
  },
  menu: {
    title: 'Master Parking',
    tabs: {
      levels: 'Niveaux',
      garage: 'Garage',
      settings: 'Réglages',
    },
    close: 'Fermer le menu',
    closeAria: 'Fermer le menu',
    home: '‹ Accueil',
    homeAria: 'Retour à l’écran d’accueil',
    headings: {
      levels: 'Choisir un niveau',
      garage: 'Garage',
      settings: 'Réglages',
    },
  },
  welcome: {
    eyebrow: 'SIMULATEUR DE PARKING',
    title: 'Master Parking',
    wordmarkLead: 'Master ',
    wordmarkAccent: 'Parking',
    wordmarkTail: ' 3D',
    message: 'Bienvenue\u202F!',
    subtitle: 'Choisis un niveau, gare la voiture et gagne des étoiles.',
    play: 'Jouer',
    playAria: 'Lancer le jeu',
    settings: 'Réglages',
    loading: 'Chargement…',
    exit: 'Quitter',
    exitAria: 'Quitter le jeu',
    exitTitle: 'Quitter le jeu\u202F?',
    exitText:
      'Tu peux revenir quand tu veux — ta progression et tes étoiles sont sauvegardées.',
    exitCancel: 'Continuer',
    exitConfirm: 'Quitter',
    thanksTitle: 'Merci d’avoir joué\u202F!',
    thanksText:
      'Ton navigateur ne permet pas de fermer l’onglet tout seul. Ferme-le maintenant, ou reviens au jeu.',
    playAgain: 'Rejouer',
  },
  levels: {
    hint: 'Termine un niveau pour débloquer le suivant (au moins 1 étoile). Les étoiles viennent de ta meilleure course.',
  },
  garage: {
    hint: 'Toutes les voitures sont débloquées. Utilise les flèches ou glisse pour parcourir, choisis une couleur, puis appuie sur CHOISIR. Ton choix reste enregistré sur cet appareil.',
    dragHint: 'glisser\u202F: tourner',
    colorsAria: 'Couleur',
    colorAria: 'couleur {color}',
    prevAria: 'Voiture précédente',
    nextAria: 'Voiture suivante',
    select: 'CHOISIR',
    selected: 'CHOISI',
    meta: '{length} m de long · {width} m de large · {feel}',
  },
  settings: {
    muted: 'Son',
    mutedHint: 'Couper / rétablir tout le son',
    volume: 'Volume',
    volumeHint: 'Volume général',
    quality: 'Haute qualité',
    qualityHint: 'Meilleur rendu, plus de chauffe',
    shadows: 'Ombres',
    shadowsHint: 'Désactivé conseillé sur mobile',
    fog: 'Brouillard / ambiance',
    fogHint: 'Brouillard de distance (air épais)',
    reducedMotion: 'Réduire les mouvements',
    reducedMotionHint: 'Atténue les secousses de caméra',
    highContrast: 'Contraste élevé',
    highContrastHint: 'Accentue les bordures de l’interface',
    vibration: 'Vibration',
    vibrationHint: 'Retour haptique si disponible',
    reset: 'Réinitialiser les réglages',
    offline: 'Les réglages sont enregistrés sur cet appareil (hors ligne).',
    language: 'Langue',
    languageHint: 'Langue de l’interface',
  },
  crash: {
    generic: 'COLLISION\u202F!',
    wall: 'Tu as touché la barrière\u202F!',
    cone: 'Tu as touché un cône\u202F!',
    vehicle: 'Tu as touché une voiture\u202F!',
  },
  banner: {
    allDone: 'Tous les niveaux terminés\u202F! 🎉',
    levelComplete:
      'Niveau {index} terminé\u202F! {stars} étoiles · {seconds} s — niveau suivant en chargement…',
  },
  road: {
    stuckHint: 'Coincé — recule dans l’autre sens',
  },
  controls: {
    steerAria: 'Direction',
    hornAria: 'Klaxon',
    // The horn pad is a small circle (~48px): "KLAXON" overflows it, so the
    // visible label is abbreviated and the full word lives in the aria-label.
    horn: 'KLAX',
    dragHint: 'glisser',
    brake: 'FREIN',
    // "ACCÉLÉRATEUR" never fits a 48px pedal; "GAZ" is the standard short form.
    gas: 'GAZ',
    gearAria: 'Vitesse {gear}',
    gearStopToast: 'Arrête-toi d’abord',
  },
  orientation: {
    title: 'Tourne ton appareil',
    text: 'Master Parking se joue en paysage. Tourne ton téléphone sur le côté et le jeu reprend là où tu t’es arrêté.',
    allowPortrait: 'Jouer en portrait quand même',
  },
  boot: {
    containerMissing: 'Erreur\u202F: conteneur de scène introuvable',
    loadFailed: 'Impossible de charger la scène',
  },
  cameraModes: {
    follow: 'Caméra de suivi',
    topOverview: 'Vue de dessus · globale',
    topCarRelative: 'Vue de dessus · voiture',
    isometric: 'Isométrique',
  },
  vehicle: {
    sport: { name: 'Coupé sport', feel: 'Très rapide · direction précise' },
    compact: { name: 'Berline compacte', feel: 'Équilibrée · facile à garer' },
    suv4: { name: 'SUV 4 portes', feel: 'Grand · agilité moyenne' },
    suv2: { name: 'Tout-terrain 2 portes', feel: 'Court · maniable' },
    pickup: { name: 'Pick-up campus', feel: 'Lourd · large' },
    truck: { name: 'Camion de fret', feel: 'Très long · lent à tourner' },
  },
};
