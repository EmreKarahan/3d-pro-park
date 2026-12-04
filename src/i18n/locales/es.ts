import type { TranslationTree } from '../types';
import { levelNameTree } from './levelNames';

/**
 * Spanish dictionary (neutral / region-independent).
 *
 * Keys mirror `en.ts` exactly (pinned by `dictionaries.test.ts`).
 *
 * Style: short, neutral game UI — infinitive on buttons ("Jugar", "Continuar",
 * "Salir"), informal "tú" in sentences, no formal "usted".
 * Vocabulary: neutral "estacionar / estacionamiento" (not Spain-only
 * "aparcar"), "coche" (understood everywhere), "reversa / marcha atrás" for
 * reversing. Opening `¿` / `¡` are always paired with their closing mark.
 */

/** Level titles (50), short enough for the grid cell and the HUD pill. */
const ES_LEVEL_NAMES: readonly string[] = [
  'Primeros pasos', // 1
  'Hacia la derecha', // 2
  'Estacionamiento', // 3
  'En paralelo', // 4
  'Marcha atrás', // 5
  'Curva en S', // 6
  'En diagonal', // 7
  'Cambio de sentido', // 8
  'Slalom', // 9
  '¡Cuidado, tráfico!', // 10
  'Cruce', // 11
  'Hueco estrecho', // 12
  'Cruce concurrido', // 13
  'Plazas apretadas', // 14
  'Paralelo experto', // 15
  'Punto ciego', // 16
  'Centro urbano', // 17
  'Esquina difícil', // 18
  'Hora punta', // 19
  'Espiral', // 20
  'Calle estrecha', // 21
  'Zigzag de conos', // 22
  'Garaje cubierto', // 23
  'Cruce de isla', // 24
  'Calle lateral', // 25
  'Doble paralelo', // 26
  'Laberinto', // 27
  'Tráfico urbano', // 28
  'Prueba experta', // 29
  'Gran final', // 30
  'Doble fila', // 31
  'Esquina cerrada', // 32
  'Cruce II', // 33
  'Cruce saturado', // 34
  'Garaje espiral', // 35
  'Callejón sinuoso', // 36
  'Paralelo estrecho', // 37
  'Ojo de aguja', // 38
  'Circunvalación', // 39
  'Reductor', // 40
  'Laberinto de plazas', // 41
  'Sin salida', // 42
  'Cruce doble', // 43
  'Plaza central', // 44
  'Paralelo experto II', // 45
  'Garaje con pilares', // 46
  'Laberinto de conos', // 47
  'Avenida concurrida', // 48
  'Examen final', // 49
  'Final de leyenda', // 50
];

export const es: TranslationTree = {
  app: {
    name: 'Master Parking',
    canvasAria: 'Escena de estacionamiento 3D',
  },
  common: {
    ok: 'OK',
    close: 'Cerrar',
    on: 'SÍ',
    off: 'NO',
    back: 'Atrás',
  },
  level: {
    title: 'Nivel {n}',
    remaining: {
      one: '{n} nivel restante',
      other: '{n} niveles restantes',
    },
    ...levelNameTree(ES_LEVEL_NAMES),
  },
  hud: {
    level: 'Nivel {n}/{total}',
    title: 'Nivel {n}/{total}{name}',
    menu: '☰ Menú',
    stars: '{n}',
    time: '{seconds} s',
    camera: 'Cámara',
    cameraAria: 'Cambiar de cámara',
    cameraAriaWithMode: 'Cámara: {mode}. Toca para cambiar.',
  },
  menu: {
    title: 'Master Parking',
    tabs: {
      levels: 'Niveles',
      garage: 'Garaje',
      settings: 'Ajustes',
    },
    close: 'Cerrar menú',
    closeAria: 'Cerrar menú',
    home: '‹ Inicio',
    homeAria: 'Volver a la pantalla de inicio',
    headings: {
      levels: 'Elegir nivel',
      garage: 'Garaje',
      settings: 'Ajustes',
    },
  },
  welcome: {
    eyebrow: 'SIMULADOR DE PARKING',
    title: 'Master Parking',
    wordmarkLead: 'Master ',
    wordmarkAccent: 'Parking',
    wordmarkTail: ' 3D',
    message: '¡Bienvenido!',
    subtitle: 'Elige un nivel, estaciona el coche y gana estrellas.',
    play: 'Jugar',
    playAria: 'Empezar el juego',
    settings: 'Ajustes',
    loading: 'Cargando…',
    exit: 'Salir',
    exitAria: 'Salir del juego',
    exitTitle: '¿Salir del juego?',
    exitText: 'Puedes volver cuando quieras: tu progreso y tus estrellas están guardados.',
    exitCancel: 'Seguir jugando',
    exitConfirm: 'Salir',
    thanksTitle: '¡Gracias por jugar!',
    thanksText:
      'Tu navegador no permite cerrar la pestaña solo. Ciérrala ahora o vuelve al juego.',
    playAgain: 'Jugar otra vez',
  },
  levels: {
    hint: 'Termina un nivel para desbloquear el siguiente (mín. 1 estrella). Las estrellas salen de tu mejor carrera.',
  },
  garage: {
    hint: 'Todos los coches están desbloqueados. Usa las flechas o desliza para verlos, elige un color y toca ELEGIR. Tu elección se guarda en este dispositivo.',
    dragHint: 'arrastra: gira',
    colorsAria: 'Color',
    colorAria: 'color {color}',
    prevAria: 'Coche anterior',
    nextAria: 'Coche siguiente',
    select: 'ELEGIR',
    selected: 'ELEGIDO',
    meta: '{length} m de largo · {width} m de ancho · {feel}',
  },
  settings: {
    muted: 'Sonido',
    mutedHint: 'Silenciar / activar todo el audio',
    volume: 'Volumen',
    volumeHint: 'Volumen general',
    quality: 'Alta calidad',
    qualityHint: 'Mejor imagen, más calor',
    shadows: 'Sombras',
    shadowsHint: 'Mejor apagadas en móvil',
    fog: 'Niebla / ambiente',
    fogHint: 'Niebla de distancia (aire denso)',
    reducedMotion: 'Reducir movimiento',
    reducedMotionHint: 'Suaviza el temblor de cámara',
    highContrast: 'Alto contraste',
    highContrastHint: 'Resalta los bordes de la interfaz',
    vibration: 'Vibración',
    vibrationHint: 'Respuesta háptica si está disponible',
    reset: 'Restablecer ajustes',
    offline: 'Los ajustes se guardan en este dispositivo (sin conexión).',
    language: 'Idioma',
    languageHint: 'Idioma de la interfaz',
  },
  crash: {
    generic: '¡CHOQUE!',
    wall: '¡Chocaste con la barrera!',
    cone: '¡Chocaste con un cono!',
    vehicle: '¡Chocaste con un coche!',
  },
  banner: {
    allDone: '¡Todos los niveles completados! 🎉',
    levelComplete:
      '¡Nivel {index} completado! {stars} estrellas · {seconds} s — cargando el siguiente…',
  },
  road: {
    stuckHint: 'Atascado: retrocede hacia el otro lado',
  },
  controls: {
    steerAria: 'Dirección',
    hornAria: 'Bocina',
    // The horn pad is a ~48px circle: "BOCINA" overflows it, so the visible
    // label is the short "CLAX" (from "claxon"); the full word stays in the
    // accessible name above.
    horn: 'CLAX',
    dragHint: 'arrastra',
    brake: 'FRENO',
    gas: 'GAS',
    gearAria: 'Marcha {gear}',
    gearStopToast: 'Detente primero',
  },
  orientation: {
    title: 'Gira el dispositivo',
    text: 'Master Parking se juega en horizontal. Gira el teléfono de lado y el juego continúa donde lo dejaste.',
    allowPortrait: 'Jugar en vertical igualmente',
  },
  boot: {
    containerMissing: 'Error: no se encontró el contenedor de la escena',
    loadFailed: 'No se pudo cargar la escena',
  },
  cameraModes: {
    follow: 'Cámara de seguimiento',
    topOverview: 'Vista superior · general',
    topCarRelative: 'Vista superior · del coche',
    isometric: 'Isométrica',
  },
  vehicle: {
    sport: { name: 'Cupé deportivo', feel: 'Muy rápido · dirección precisa' },
    compact: { name: 'Sedán compacto', feel: 'Equilibrado · fácil de estacionar' },
    suv4: { name: 'SUV 4 puertas', feel: 'Grande · agilidad media' },
    suv2: { name: 'Todoterreno 2 puertas', feel: 'Corto · ágil' },
    pickup: { name: 'Pickup campus', feel: 'Pesado · ancho' },
    truck: { name: 'Camión de carga', feel: 'Muy largo · lento al girar' },
  },
};
