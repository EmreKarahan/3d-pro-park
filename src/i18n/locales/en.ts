import type { TranslationTree } from '../types';
import { EN_LEVEL_NAMES, levelNameTree } from './levelNames';

/**
 * English dictionary (default language).
 *
 * Keep strings short: they are game UI, read at a glance on a phone.
 * Values support `{name}` interpolation; pass `n` (or `count`) to pick a
 * plural form, e.g. `level.remaining: { one: '{n} level left', other: ... }`.
 */
export const en: TranslationTree = {
  app: {
    name: '3D Pro Park',
    canvasAria: '3D parking scene',
  },
  common: {
    ok: 'OK',
    close: 'Close',
    on: 'ON',
    off: 'OFF',
    back: 'Back',
  },
  level: {
    title: 'Level {n}',
    remaining: {
      one: '{n} level left',
      other: '{n} levels left',
    },
    ...levelNameTree(EN_LEVEL_NAMES),
  },
  hud: {
    level: 'Level {n}/{total}',
    title: 'Level {n}/{total}{name}',
    menu: '☰ Menu',
    stars: '{n}',
    time: '{seconds} s',
    camera: 'Camera',
    cameraAria: 'Change camera mode',
    cameraAriaWithMode: 'Camera mode: {mode}. Tap to change.',
  },
  menu: {
    title: '3D Pro Park',
    tabs: {
      levels: 'Levels',
      garage: 'Garage',
      settings: 'Settings',
    },
    close: 'Close menu',
    closeAria: 'Close menu',
    home: '‹ Home',
    homeAria: 'Back to the home screen',
    headings: {
      levels: 'Select Level',
      garage: 'Garage',
      settings: 'Settings',
    },
  },
  welcome: {
    eyebrow: 'PARKING SIMULATOR',
    title: '3D Pro Park',
    wordmarkLead: '3D ',
    wordmarkAccent: 'Pro',
    wordmarkTail: ' Park',
    message: 'Welcome!',
    subtitle: 'Pick a level, park the car and earn stars.',
    play: 'Play',
    playAria: 'Start the game',
    settings: 'Settings',
    loading: 'Loading…',
    exit: 'Exit',
    exitAria: 'Quit the game',
    exitTitle: 'Quit the game?',
    exitText: 'You can come back any time — your progress and stars are saved.',
    exitCancel: 'Keep playing',
    exitConfirm: 'Quit',
    thanksTitle: 'Thanks for playing!',
    thanksText: 'Your browser does not allow the tab to close itself. You can simply close it now, or jump back in.',
    playAgain: 'Play again',
  },
  levels: {
    hint: 'Finish a level to unlock the next one (at least 1 star). Stars are saved from your best run.',
  },
  garage: {
    hint: 'All cars are unlocked. Use the arrows or swipe to browse, pick a colour, then tap SELECT. Your choice is saved on this device and applies to the next level.',
    dragHint: 'drag: spin',
    colorsAria: 'Colour',
    colorAria: 'colour {color}',
    prevAria: 'Previous car',
    nextAria: 'Next car',
    select: 'SELECT',
    selected: 'SELECTED',
    meta: '{length} m long · {width} m wide · {feel}',
  },
  settings: {
    muted: 'Sound',    mutedHint: 'Mute / unmute all audio',
    volume: 'Volume',
    volumeHint: 'Master volume',
    quality: 'High quality',
    qualityHint: 'Better visuals, more heat',
    shadows: 'Shadows',
    shadowsHint: 'Off is recommended on mobile',
    fog: 'Fog / atmosphere',
    fogHint: 'Distance fog (thicker air)',
    reducedMotion: 'Reduce motion',
    reducedMotionHint: 'Softens camera shake',
    highContrast: 'High contrast',
    highContrastHint: 'Makes UI borders stand out',
    vibration: 'Vibration',
    vibrationHint: 'Haptic feedback where supported',
    reset: 'Reset settings',
    offline: 'Settings are saved on this device (offline).',
    language: 'Language',
    languageHint: 'Interface language',
  },
  crash: {
    generic: 'CRASH!',
    wall: 'You hit the barrier!',
    cone: 'You hit a cone!',
    vehicle: 'You hit a car!',
  },
  banner: {
    allDone: 'All levels complete! 🎉',
    levelComplete:
      'Level {index} complete! {stars} stars · {seconds}s — loading the next level…',
  },
  road: {
    stuckHint: 'Stuck — back out the other way',
  },
  controls: {
    steerAria: 'Steering',
    hornAria: 'Horn',
    horn: 'HORN',
    dragHint: 'drag',
    brake: 'BRAKE',
    gas: 'GAS',
    gearAria: 'Gear {gear}',
    gearStopToast: 'Stop first',
  },
  orientation: {
    title: 'Rotate your device',
    text: '3D Pro Park is played in landscape. Turn your phone sideways and the game continues where you left off.',
    allowPortrait: 'Play in portrait anyway',
  },
  boot: {
    containerMissing: 'Error: scene container not found',
    loadFailed: 'Could not load the scene',
  },
  cameraModes: {
    follow: 'Follow camera',
    topOverview: 'Top view · overview',
    topCarRelative: 'Top view · car aligned',
    isometric: 'Isometric',
  },
  vehicle: {
    sport: { name: 'Sport Coupe', feel: 'Very fast · sharp steering' },
    compact: { name: 'Compact Sedan', feel: 'Balanced · easy to park' },
    suv4: { name: '4-Door SUV', feel: 'Large · medium agility' },
    suv2: { name: '2-Door Offroad', feel: 'Short · nimble turning' },
    pickup: { name: 'Campus Pickup', feel: 'Heavy · wide body' },
    truck: { name: 'Cargo Truck', feel: 'Longest · slow turning' },
  },
  ...levelNameTree(EN_LEVEL_NAMES),
};