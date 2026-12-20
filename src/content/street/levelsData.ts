// @ts-nocheck
/* eslint-disable */
/**
 * 50 hand-designed street levels, ported verbatim from the tested reference
 * (`assetsofgame/harita_paketi/levels_data.js`).
 *
 * DO NOT reformat: this is the authoritative layout data. New levels are added
 * here (and get their scenery via `D(n, paint, props)`).
 *
 * Coordinates are 2D world units (1200 x 650, y down), see `streetConstants`.
 */
// --- Bölüm tasarım yardımcıları ---
const frame = (x1, y1, x2, y2, t = 25) => [
    { x: x1, y: y1, w: x2 - x1, h: t },
    { x: x1, y: y2 - t, w: x2 - x1, h: t },
    { x: x1, y: y1, w: t, h: y2 - y1 },
    { x: x2 - t, y: y1, w: t, h: y2 - y1 }
];
const pcar = (x, y, angle, color) => ({ x, y, w: 78, h: 38, angle, color });
const cone = (x, y, r = 10) => ({ x, y, r });
const mover = (x, y, vx, vy, minX, maxX, minY, maxY, color) =>
    ({ x, y, w: 78, h: 38, vx, vy, minX, maxX, minY, maxY, angle: Math.atan2(vy, vx), color });
// Kavşak (dört köşe blok) – yollar: yatay y=250..400, dikey x=525..675
const crossBlocks = () => [
    { x: 105, y: 120, w: 420, h: 130 }, { x: 675, y: 120, w: 420, h: 130 },
    { x: 105, y: 400, w: 420, h: 130 }, { x: 675, y: 400, w: 420, h: 130 }
];
// Boşluk (c) kadar pay bırakan yan araçlar: dik ve paralel park yerleri
const perpSlot = (tx, ty, ang, c, c1 = '#ef4444', c2 = '#3b82f6') => {
    const d = 38 + c / 2, lx = -Math.sin(ang) * d, ly = Math.cos(ang) * d;
    return [pcar(Math.round(tx + lx), Math.round(ty + ly), ang + PI, c1), pcar(Math.round(tx - lx), Math.round(ty - ly), ang + PI, c2)];
};
const parSlot = (tx, ty, ang, c, c1 = '#ef4444', c2 = '#3b82f6') => {
    const d = 78 + c / 2, lx = Math.cos(ang) * d, ly = Math.sin(ang) * d;
    return [pcar(Math.round(tx + lx), Math.round(ty + ly), ang, c1), pcar(Math.round(tx - lx), Math.round(ty - ly), ang, c2)];
};
const COLS = ['#ef4444', '#3b82f6', '#f59e0b', '#10b981', '#a855f7', '#ec4899', '#eab308', '#06b6d4', '#f43f5e', '#6366f1', '#14b8a6', '#f97316'];
// Yatay sıra araç (dik park): x listesi, her biri farklı renk
const carRow = (xs, y, ang, skip = []) => xs.filter(x => !skip.includes(x)).map((x, i) => pcar(x, y, ang, COLS[(i + Math.floor(x / 56)) % COLS.length]));
const xr = (a, b, step) => { const o = []; for (let x = a; x <= b; x += step) o.push(x); return o; };
const PI = Math.PI;

// 50 BÖLÜM TASARIMI (park yerleri bölüm ilerledikçe daralır)
const LEVELS = [
    { // 1
        nameKey: "level.1.name", parTime: 10,
        start: { x: 220, y: 325, angle: 0 },
        target: { x: 920, y: 325, angle: 0 },
        walls: frame(100, 180, 1100, 470),
        parkedCars: [],
        cones: [cone(840, 265), cone(840, 385)],
        movers: []
    },
    { // 2
        nameKey: "level.2.name", parTime: 12,
        start: { x: 200, y: 220, angle: 0 },
        target: { x: 800, y: 430, angle: 0 },
        walls: [...frame(80, 100, 1120, 550), { x: 450, y: 125, w: 30, h: 210 }],
        parkedCars: [pcar(682, 430, 0, '#ef4444'), pcar(918, 430, 0, '#f59e0b')],
        cones: [cone(560, 360)],
        movers: []
    },
    { // 3
        nameKey: "level.3.name", parTime: 14,
        start: { x: 200, y: 440, angle: 0 },
        target: { x: 750, y: 195, angle: -PI / 2 },
        walls: frame(80, 90, 1120, 560),
        parkedCars: [
            pcar(610, 195, PI / 2, '#ec4899'), pcar(680, 195, PI / 2, '#f59e0b'),
            pcar(820, 195, PI / 2, '#8b5cf6'), pcar(890, 195, PI / 2, '#10b981')
        ],
        cones: [cone(380, 340), cone(480, 340)],
        movers: []
    },
    { // 4
        nameKey: "level.4.name", parTime: 16,
        start: { x: 240, y: 280, angle: 0 },
        target: { x: 640, y: 435, angle: 0 },
        walls: [
            { x: 80, y: 120, w: 1040, h: 25 }, { x: 80, y: 490, w: 1040, h: 35 },
            { x: 80, y: 120, w: 25, h: 405 }, { x: 1095, y: 120, w: 25, h: 405 }
        ],
        parkedCars: [pcar(532, 435, 0, '#10b981'), pcar(748, 435, 0, '#6366f1'), pcar(940, 435, 0, '#f43f5e')],
        cones: [],
        movers: []
    },
    { // 5
        nameKey: "level.5.name", parTime: 16,
        start: { x: 880, y: 240, angle: 0 },
        target: { x: 260, y: 410, angle: 0 },
        walls: [...frame(100, 110, 1100, 540), { x: 125, y: 310, w: 360, h: 30 }],
        parkedCars: [pcar(430, 410, 0, '#eab308')],
        cones: [cone(640, 200), cone(640, 320)],
        movers: []
    },
    { // 6
        nameKey: "level.6.name", parTime: 18,
        start: { x: 180, y: 450, angle: 0 },
        target: { x: 980, y: 200, angle: 0 },
        walls: [...frame(80, 100, 1120, 550), { x: 380, y: 270, w: 30, h: 255 }, { x: 720, y: 125, w: 30, h: 255 }],
        parkedCars: [],
        cones: [cone(550, 220), cone(550, 420)],
        movers: []
    },
    { // 7
        nameKey: "level.7.name", parTime: 16,
        start: { x: 200, y: 440, angle: 0 },
        target: { x: 750, y: 215, angle: -PI / 4 },
        walls: frame(80, 90, 1120, 560),
        parkedCars: [pcar(792, 257, -PI / 4, '#ef4444'), pcar(708, 173, -PI / 4, '#06b6d4')],
        cones: [cone(420, 360)],
        movers: []
    },
    { // 8
        nameKey: "level.8.name", parTime: 20,
        start: { x: 220, y: 195, angle: 0 },
        target: { x: 240, y: 445, angle: PI },
        walls: [...frame(80, 95, 1120, 555), { x: 105, y: 310, w: 730, h: 30 }],
        parkedCars: [pcar(405, 445, PI, '#a855f7')],
        cones: [cone(960, 220), cone(960, 420)],
        movers: []
    },
    { // 9
        nameKey: "level.9.name", parTime: 18,
        start: { x: 180, y: 325, angle: 0 },
        target: { x: 1000, y: 325, angle: 0 },
        walls: frame(80, 120, 1120, 530),
        parkedCars: [],
        cones: [
            cone(350, 230, 11), cone(350, 310, 11), cone(530, 340, 11), cone(530, 420, 11),
            cone(710, 230, 11), cone(710, 310, 11), cone(870, 265, 11), cone(870, 385, 11)
        ],
        movers: []
    },
    { // 10
        nameKey: "level.10.name", parTime: 18,
        start: { x: 180, y: 325, angle: 0 },
        target: { x: 980, y: 325, angle: 0 },
        walls: frame(80, 100, 1120, 550),
        parkedCars: [pcar(980, 255, 0, '#ef4444'), pcar(980, 395, 0, '#f59e0b')],
        cones: [],
        movers: [mover(580, 200, 0, 0.8, 580, 580, 180, 470, '#eab308')]
    },
    { // 11  KAVŞAK: yan yollardan gelen trafiği geç, çıkmaz sokaktaki yere park et
        nameKey: "level.11.name", parTime: 22,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 600, y: 470, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks()],
        parkedCars: [pcar(330, 275, 0, '#ec4899'), pcar(820, 375, 0, '#8b5cf6')],
        cones: [cone(548, 418), cone(652, 418)],
        movers: [
            mover(565, 170, 0, 0.85, 565, 565, 165, 365, '#eab308'),
            mover(635, 360, 0, -0.85, 635, 635, 165, 365, '#14b8a6')
        ]
    },
    { // 12
        nameKey: "level.12.name", parTime: 22,
        start: { x: 220, y: 220, angle: 0 },
        target: { x: 600, y: 445, angle: PI / 2 },
        walls: [...frame(80, 100, 1120, 550), { x: 105, y: 360, w: 455, h: 165 }, { x: 640, y: 360, w: 455, h: 165 }],
        parkedCars: [],
        cones: [cone(480, 220), cone(720, 220)],
        movers: []
    },
    { // 13
        nameKey: "level.13.name", parTime: 22,
        start: { x: 180, y: 450, angle: 0 },
        target: { x: 980, y: 200, angle: 0 },
        walls: frame(80, 95, 1120, 555),
        parkedCars: [pcar(868, 200, 0, '#6366f1')],
        cones: [],
        movers: [
            mover(440, 180, 0, 0.85, 440, 440, 170, 480, '#f97316'),
            mover(700, 470, 0, -0.85, 700, 700, 170, 480, '#14b8a6')
        ]
    },
    { // 14  SIKIŞIK OTOPARK: sıra sıra park etmiş araçlar arasındaki tek boşluk
        nameKey: "level.14.name", parTime: 28,
        start: { x: 150, y: 325, angle: 0 },
        target: { x: 610, y: 190, angle: -PI / 2 },
        walls: frame(80, 95, 1120, 555),
        parkedCars: [
            pcar(330, 190, PI / 2, '#ef4444'), pcar(386, 190, PI / 2, '#3b82f6'), pcar(442, 190, PI / 2, '#f59e0b'),
            pcar(498, 190, PI / 2, '#10b981'), pcar(561, 190, PI / 2, '#a855f7'),
            pcar(659, 190, PI / 2, '#ec4899'), pcar(715, 190, PI / 2, '#eab308'), pcar(771, 190, PI / 2, '#06b6d4'),
            pcar(827, 190, PI / 2, '#f43f5e'), pcar(883, 190, PI / 2, '#6366f1'),
            pcar(330, 462, PI / 2, '#14b8a6'), pcar(386, 462, PI / 2, '#f97316'), pcar(442, 462, PI / 2, '#8b5cf6'),
            pcar(498, 462, PI / 2, '#ef4444'), pcar(554, 462, PI / 2, '#3b82f6'),
            pcar(666, 462, PI / 2, '#f59e0b'), pcar(722, 462, PI / 2, '#10b981'), pcar(778, 462, PI / 2, '#ec4899'),
            pcar(834, 462, PI / 2, '#a855f7'), pcar(890, 462, PI / 2, '#eab308')
        ],
        cones: [cone(420, 330), cone(800, 330)],
        movers: []
    },
    { // 15
        nameKey: "level.15.name", parTime: 22,
        start: { x: 960, y: 250, angle: PI },
        target: { x: 520, y: 435, angle: PI },
        walls: [
            { x: 80, y: 110, w: 1040, h: 25 }, { x: 80, y: 495, w: 1040, h: 35 },
            { x: 80, y: 110, w: 25, h: 420 }, { x: 1095, y: 110, w: 25, h: 420 },
            { x: 250, y: 240, w: 320, h: 25 }
        ],
        parkedCars: [pcar(425, 435, PI, '#ec4899'), pcar(615, 435, PI, '#ef4444')],
        cones: [],
        movers: []
    },
    { // 16
        nameKey: "level.16.name", parTime: 25,
        start: { x: 180, y: 185, angle: 0 },
        target: { x: 980, y: 455, angle: 0 },
        walls: [
            ...frame(80, 90, 1120, 560),
            { x: 320, y: 115, w: 30, h: 270 }, { x: 580, y: 265, w: 30, h: 270 }, { x: 830, y: 115, w: 30, h: 260 }
        ],
        parkedCars: [pcar(870, 455, 0, '#8b5cf6')],
        cones: [cone(450, 450)],
        movers: []
    },
    { // 17  ŞEHİR MERKEZİ: kavşak + yoğun trafik + dar paralel park
        nameKey: "level.17.name", parTime: 30,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 900, y: 366, angle: 0 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks()],
        parkedCars: [pcar(330, 275, 0, '#ec4899'), pcar(805, 366, 0, '#ef4444'), pcar(995, 366, 0, '#f59e0b')],
        cones: [],
        movers: [
            mover(565, 170, 0, 0.85, 565, 565, 165, 365, '#eab308'),
            mover(635, 360, 0, -0.85, 635, 635, 165, 365, '#14b8a6'),
            mover(880, 280, 0.8, 0, 720, 1040, 280, 280, '#06b6d4')
        ]
    },
    { // 18
        nameKey: "level.18.name", parTime: 30,
        start: { x: 170, y: 455, angle: 0 },
        target: { x: 1005, y: 185, angle: -PI / 2 },
        walls: [...frame(80, 85, 1120, 565), { x: 350, y: 330, w: 30, h: 210 }, { x: 760, y: 110, w: 30, h: 230 }],
        parkedCars: [pcar(955, 185, PI / 2, '#ef4444'), pcar(1055, 185, PI / 2, '#8b5cf6'), pcar(540, 455, 0, '#f59e0b')],
        cones: [cone(240, 240), cone(540, 210)],
        movers: [mover(660, 380, 0.85, 0, 460, 960, 380, 380, '#06b6d4')]
    },
    { // 19  Yoğun Saat: doğudan gel, kavşağı geç, batı koldaki dar paralel yere park et
        nameKey: "level.19.name", parTime: 30,
        start: { x: 1030, y: 295, angle: PI },
        target: { x: 300, y: 366, angle: 0 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks()],
        parkedCars: [pcar(207, 366, 0, '#ef4444'), pcar(393, 366, 0, '#3b82f6'), pcar(860, 375, 0, '#f59e0b')],
        cones: [],
        movers: [
            mover(565, 170, 0, 1.0, 565, 565, 165, 365, '#eab308'),
            mover(635, 360, 0, -1.0, 635, 635, 165, 365, '#14b8a6')
        ]
    },
    { // 20  Sarmal Otopark: üç bariyerli kıvrımlı yol, sonunda dar dik yer
        nameKey: "level.20.name", parTime: 34,
        start: { x: 170, y: 460, angle: 0 },
        target: { x: 1000, y: 200, angle: -PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 300, y: 120, w: 25, h: 280 }, { x: 520, y: 250, w: 25, h: 280 }, { x: 740, y: 120, w: 25, h: 280 }],
        parkedCars: [pcar(902, 200, PI / 2, '#8b5cf6'), pcar(951, 200, PI / 2, '#ef4444'), pcar(1049, 200, PI / 2, '#10b981')],
        cones: [cone(420, 300), cone(640, 440)],
        movers: [mover(422, 160, 0, 0.9, 422, 422, 160, 490, '#06b6d4')]
    },
    { // 21  Dar Sokak: iki yana park etmiş arabalar arasında kıvrıl
        nameKey: "level.21.name", parTime: 32,
        start: { x: 170, y: 200, angle: 0 },
        target: { x: 1010, y: 470, angle: -PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 250, y: 120, w: 700, h: 150 }, { x: 250, y: 380, w: 700, h: 150 }],
        parkedCars: [
            pcar(440, 292, 0, '#ef4444'), pcar(620, 358, 0, '#f59e0b'), pcar(800, 292, 0, '#3b82f6'),
            pcar(960, 470, PI / 2, '#8b5cf6'), pcar(1060, 470, PI / 2, '#ec4899')
        ],
        cones: [cone(1000, 330), cone(1050, 330)],
        movers: []
    },
    { // 22  Zigzag Duba: slalom + dar paralel
        nameKey: "level.22.name", parTime: 30,
        start: { x: 170, y: 220, angle: 0 },
        target: { x: 960, y: 440, angle: 0 },
        walls: frame(80, 120, 1120, 530),
        parkedCars: [pcar(869, 440, 0, '#ef4444'), pcar(1051, 440, 0, '#06b6d4')],
        cones: [
            cone(300, 220, 11), cone(400, 300, 11), cone(500, 220, 11), cone(600, 300, 11), cone(700, 220, 11), cone(800, 300, 11),
            cone(420, 450, 11), cone(640, 450, 11)
        ],
        movers: []
    },
    { // 23  Kapalı Otopark: kolonlar ve dolaşan araç
        nameKey: "level.23.name", parTime: 36,
        start: { x: 150, y: 325, angle: 0 },
        target: { x: 610, y: 462, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 330, y: 310, w: 30, h: 30 }, { x: 880, y: 310, w: 30, h: 30 }],
        parkedCars: [
            pcar(330, 190, PI / 2, '#ef4444'), pcar(386, 190, PI / 2, '#3b82f6'), pcar(442, 190, PI / 2, '#f59e0b'), pcar(498, 190, PI / 2, '#10b981'),
            pcar(554, 190, PI / 2, '#a855f7'), pcar(610, 190, PI / 2, '#ec4899'), pcar(666, 190, PI / 2, '#eab308'), pcar(722, 190, PI / 2, '#06b6d4'),
            pcar(778, 190, PI / 2, '#f43f5e'), pcar(834, 190, PI / 2, '#6366f1'),
            pcar(330, 462, PI / 2, '#14b8a6'), pcar(386, 462, PI / 2, '#f97316'), pcar(442, 462, PI / 2, '#8b5cf6'), pcar(498, 462, PI / 2, '#ef4444'),
            pcar(562, 462, PI / 2, '#3b82f6'), pcar(658, 462, PI / 2, '#f59e0b'),
            pcar(714, 462, PI / 2, '#10b981'), pcar(770, 462, PI / 2, '#ec4899'), pcar(826, 462, PI / 2, '#a855f7')
        ],
        cones: [],
        movers: [mover(600, 290, 0.9, 0, 400, 800, 290, 290, '#eab308')]
    },
    { // 24  Ada Kavşağı: ortada ada, iki yönlü trafik, dar çıkmaz bölme
        nameKey: "level.24.name", parTime: 34,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 600, y: 470, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks(), { x: 575, y: 300, w: 50, h: 50 }],
        parkedCars: [pcar(330, 275, 0, '#ec4899'), pcar(820, 375, 0, '#8b5cf6')],
        cones: [cone(556, 418), cone(644, 418)],
        movers: [
            mover(548, 170, 0, 1.0, 548, 548, 165, 365, '#eab308'),
            mover(652, 360, 0, -1.0, 652, 652, 165, 365, '#14b8a6')
        ]
    },
    { // 25  Geri Geri: dar bir ara sokağa park
        nameKey: "level.25.name", parTime: 32,
        start: { x: 170, y: 200, angle: 0 },
        target: { x: 600, y: 440, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 105, y: 320, w: 455, h: 210 }, { x: 640, y: 320, w: 455, h: 210 }],
        parkedCars: [
            pcar(300, 152, 0, '#ef4444'), pcar(465, 152, 0, '#10b981'), pcar(825, 152, 0, '#ec4899'), pcar(985, 152, 0, '#eab308'),
            pcar(385, 224, 0, '#f59e0b'), pcar(745, 224, PI, '#3b82f6'), pcar(905, 224, 0, '#a855f7'), pcar(1040, 270, PI / 2, '#06b6d4')
        ],
        cones: [cone(538, 302), cone(662, 302)],
        movers: []
    },
    { // 26  Çifte Paralel: karşıdan trafik akarken paralel park
        nameKey: "level.26.name", parTime: 34,
        start: { x: 170, y: 190, angle: 0 },
        target: { x: 700, y: 455, angle: 0 },
        walls: [...frame(80, 110, 1120, 540), { x: 300, y: 250, w: 795, h: 25 }],
        // Paralel komşular c=24 ile yerleştirildi (78x38 görünür gövde kutusu
        // ile sıfır toleransta planlayıcı çözümü var; eskiden 613/787 idi).
        parkedCars: [...parSlot(700, 455, 0, 24, '#ef4444', '#f59e0b'), pcar(430, 455, 0, '#10b981')],
        cones: [],
        movers: [mover(900, 315, -1.0, 0, 200, 1050, 315, 315, '#06b6d4')]
    },
    { // 27  Labirent
        nameKey: "level.27.name", parTime: 40,
        start: { x: 170, y: 460, angle: 0 },
        target: { x: 990, y: 325, angle: 0 },
        walls: [...frame(80, 95, 1120, 555), { x: 300, y: 120, w: 25, h: 280 }, { x: 480, y: 250, w: 25, h: 280 }, { x: 660, y: 120, w: 25, h: 280 }, { x: 840, y: 250, w: 25, h: 280 }],
        parkedCars: [pcar(990, 275, 0, '#ef4444'), pcar(990, 375, 0, '#8b5cf6')],
        cones: [cone(400, 330), cone(580, 330), cone(760, 330, 11)],
        movers: []
    },
    { // 28  Şehir Trafiği
        nameKey: "level.28.name", parTime: 38,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 900, y: 366, angle: 0 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks()],
        // Paralel komşular c=40: 78x38 gövdeyle 2 birim açıklıkla çözüm.
        parkedCars: [pcar(330, 275, 0, '#ec4899'), ...parSlot(900, 366, 0, 40, '#ef4444', '#f59e0b')],
        cones: [],
        movers: [
            mover(565, 170, 0, 1.05, 565, 565, 165, 365, '#eab308'),
            mover(635, 360, 0, -1.05, 635, 635, 165, 365, '#14b8a6'),
            mover(880, 285, 0.9, 0, 720, 1040, 285, 285, '#06b6d4'),
            mover(300, 285, -0.9, 0, 150, 450, 285, 285, '#f97316')
        ]
    },
    { // 29  Usta Sınavı: dik yer çok dar, girişte dubalar, devriye araç
        nameKey: "level.29.name", parTime: 36,
        start: { x: 150, y: 450, angle: 0 },
        target: { x: 700, y: 190, angle: -PI / 2 },
        walls: frame(80, 95, 1120, 555),
        parkedCars: [
            pcar(417, 190, PI / 2, '#ef4444'), pcar(473, 190, PI / 2, '#3b82f6'), pcar(529, 190, PI / 2, '#f59e0b'), pcar(585, 190, PI / 2, '#10b981'),
            pcar(653, 190, PI / 2, '#a855f7'), pcar(747, 190, PI / 2, '#ec4899'),
            pcar(815, 190, PI / 2, '#eab308'), pcar(871, 190, PI / 2, '#06b6d4'), pcar(927, 190, PI / 2, '#f43f5e')
        ],
        cones: [cone(650, 265), cone(750, 265), cone(300, 330), cone(900, 330)],
        movers: [mover(600, 390, 0.9, 0, 220, 1000, 390, 390, '#14b8a6')]
    },
    { // 30  Büyük Final: ada kavşağı, hızlı trafik, iki araç arasında çok dar çıkmaz yer
        nameKey: "level.30.name", parTime: 40,
        start: { x: 1030, y: 352, angle: PI },
        target: { x: 600, y: 470, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks(), { x: 575, y: 300, w: 50, h: 50 }],
        parkedCars: [pcar(553, 470, PI / 2, '#ef4444'), pcar(647, 470, PI / 2, '#8b5cf6'), pcar(330, 275, 0, '#ec4899')],
        cones: [cone(556, 420), cone(644, 420)],
        movers: [
            mover(548, 170, 0, 1.0, 548, 548, 165, 365, '#eab308'),
            mover(652, 360, 0, -1.0, 652, 652, 165, 365, '#14b8a6'),
            mover(760, 285, -0.85, 0, 720, 1040, 285, 285, '#06b6d4')
        ]
    },
    { // 31  Çift Sıra: ortada sıra sıra araç, iki dar koridor
        nameKey: "level.31.name", parTime: 38,
        start: { x: 150, y: 325, angle: 0 },
        target: { x: 600, y: 185, angle: -PI / 2 },
        walls: frame(80, 95, 1120, 555),
        parkedCars: [
            ...perpSlot(600, 185, -PI / 2, 26, '#ef4444', '#3b82f6'),
            ...carRow([325, 381, 437, 493], 185, PI / 2), ...carRow([707, 763, 819, 875], 185, PI / 2),
            ...carRow([380, 470, 560, 650, 740, 830], 325, 0),
            ...carRow([325, 381, 437, 493, 549, 651, 707, 763, 819, 875], 465, PI / 2)
        ],
        cones: [],
        movers: []
    },
    { // 32  Dar Köşe: L şeklinde sokak, sonunda dar çıkmaz
        nameKey: "level.32.name", parTime: 36,
        start: { x: 170, y: 190, angle: 0 },
        target: { x: 930, y: 470, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 105, y: 285, w: 780, h: 245 }, { x: 975, y: 285, w: 120, h: 245 }],
        parkedCars: [pcar(400, 150, 0, '#ef4444'), pcar(580, 248, 0, '#f59e0b'), pcar(740, 150, 0, '#10b981')],
        cones: [cone(868, 268)],
        movers: []
    },
    { // 33  Kavşak II
        nameKey: "level.33.name", parTime: 38,
        start: { x: 1030, y: 352, angle: PI },
        target: { x: 300, y: 366, angle: 0 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks()],
        // c=30: 78x38 görünür gövde kutusuyla kavşaktan paralel park çözümü.
        parkedCars: [...parSlot(300, 366, 0, 40, '#ef4444', '#3b82f6'), pcar(860, 375, 0, '#f59e0b')],
        cones: [],
        movers: [
            mover(565, 170, 0, 1.1, 565, 565, 165, 365, '#eab308'),
            mover(635, 360, 0, -1.1, 635, 635, 165, 365, '#14b8a6'),
            mover(880, 285, -0.9, 0, 720, 1040, 285, 285, '#06b6d4'),
            mover(300, 285, 0.9, 0, 150, 450, 285, 285, '#f97316')
        ]
    },
    { // 34  Kalabalık Kavşak
        nameKey: "level.34.name", parTime: 40,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 600, y: 470, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks()],
        parkedCars: [pcar(330, 275, 0, '#ec4899'), pcar(820, 375, 0, '#8b5cf6'), pcar(900, 275, PI, '#06b6d4')],
        cones: [cone(554, 420), cone(646, 420)],
        movers: [
            mover(565, 170, 0, 1.1, 565, 565, 165, 365, '#eab308'),
            mover(635, 360, 0, -1.1, 635, 635, 165, 365, '#14b8a6'),
            mover(900, 285, -0.9, 0, 720, 1040, 285, 285, '#f97316')
        ]
    },
    { // 35  Spiral Garaj
        nameKey: "level.35.name", parTime: 44,
        start: { x: 170, y: 460, angle: 0 },
        target: { x: 1000, y: 200, angle: -PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 300, y: 120, w: 25, h: 280 }, { x: 480, y: 250, w: 25, h: 280 }, { x: 660, y: 120, w: 25, h: 280 }, { x: 840, y: 250, w: 25, h: 280 }],
        parkedCars: [...perpSlot(1000, 200, -PI / 2, 22, '#ef4444', '#10b981'), pcar(900, 330, 0, '#f59e0b')],
        cones: [cone(400, 330), cone(760, 330)],
        movers: [mover(582, 160, 0, 0.95, 582, 582, 160, 490, '#06b6d4')]
    },
    { // 36  Yılan Sokak: üç şeritli "yılan" (kolaylaştırıldı — geniş park koridoru)
        nameKey: "level.36.name", parTime: 42,
        start: { x: 170, y: 165, angle: 0 },
        // Hedef park koridorunun ortasında (koridor 403..550, merkez ~476).
        target: { x: 900, y: 476, angle: 0 },
        // Bariyerler: üst 128, orta 125, PARK koridoru 147 birim.
        // (Eskiden 135 / 145 / 120, hedef y=490 ve c=26 idi.) Ölçümle seçildi:
        // park koridoru ≥145 olunca paralel manevra için yeterli yan şerit kalıyor.
        walls: [
            ...frame(80, 75, 1120, 575),
            { x: 105, y: 228, w: 700, h: 25 },
            { x: 295, y: 378, w: 800, h: 25 }
        ],
        // Orta koridordaki iki araç kaldırıldı: dar koridorda zorunlu S manevrası
        // yaratıyorlardı. Hedefin yanındaki paralel komşular artık c=70 ile
        // yerleştiriliyor (eskiden c=26 idi → yalnızca 13 birim yan pay).
        parkedCars: [...parSlot(900, 476, 0, 70, '#10b981', '#a855f7')],
        cones: [],
        movers: []
    },
    { // 37  Sıkı Paralel: iki yanı dolu cadde, hızlı araç
        nameKey: "level.37.name", parTime: 42,
        start: { x: 150, y: 255, angle: 0 },
        target: { x: 640, y: 470, angle: 0 },
        walls: frame(80, 110, 1120, 540),
        parkedCars: [
            // c=26: görünür gövde kutusu (78x38) ile geri paralel park çözülür.
            ...parSlot(640, 470, 0, 26, '#ef4444', '#3b82f6'),
            pcar(376, 470, 0, '#f59e0b'), pcar(464, 470, 0, '#10b981'), pcar(288, 470, 0, '#ec4899'),
            pcar(816, 470, 0, '#a855f7'), pcar(904, 470, 0, '#eab308'), pcar(992, 470, 0, '#06b6d4'),
            ...[300, 388, 476, 564, 652, 740, 828, 916].map((x, i) => pcar(x, 190, PI, COLS[(i + 3) % COLS.length]))
        ],
        cones: [],
        movers: [mover(900, 330, -1.0, 0, 150, 1060, 330, 330, '#14b8a6')]
    },
    { // 38  İğne Deliği: dar kapı + dar dik yer
        nameKey: "level.38.name", parTime: 38,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 900, y: 470, angle: -PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 560, y: 120, w: 25, h: 215 }, { x: 560, y: 399, w: 25, h: 131 }],
        parkedCars: [...perpSlot(900, 470, -PI / 2, 22, '#ef4444', '#10b981'), pcar(800, 200, 0, '#f59e0b'), pcar(960, 250, PI, '#3b82f6')],
        cones: [cone(520, 300), cone(520, 430)],
        movers: []
    },
    { // 39  Çevre Yolu: merkez blok etrafında dönen yol
        nameKey: "level.39.name", parTime: 42,
        start: { x: 170, y: 325, angle: 0 },
        // y=433 + c=28: 78x38 gövde kutusuyla park manevrasına yeterli pay.
        target: { x: 600, y: 433, angle: 0 },
        walls: [...frame(80, 95, 1120, 555), { x: 330, y: 250, w: 540, h: 150 }],
        parkedCars: [...parSlot(600, 433, 0, 44, '#ef4444', '#3b82f6'), pcar(420, 433, 0, '#f59e0b'), pcar(780, 433, 0, '#10b981'), pcar(500, 150, PI, '#a855f7')],
        cones: [],
        movers: [
            mover(300, 180, 1.0, 0, 150, 1000, 180, 180, '#eab308'),
            mover(980, 160, 0, 1.0, 980, 980, 160, 500, '#14b8a6')
        ]
    },
    { // 40  Hız Kesici: hızlı trafik kuşağı
        nameKey: "level.40.name", parTime: 42,
        start: { x: 170, y: 450, angle: 0 },
        target: { x: 900, y: 200, angle: 0 },
        walls: frame(80, 95, 1120, 555),
        parkedCars: [...parSlot(900, 200, 0, 32, '#ef4444', '#3b82f6')],
        cones: [cone(1000, 320), cone(760, 330)],
        movers: [
            mover(340, 175, 0, 1.2, 340, 340, 170, 480, '#eab308'),
            mover(520, 480, 0, -1.2, 520, 520, 170, 480, '#14b8a6'),
            mover(700, 175, 0, 1.2, 700, 700, 170, 480, '#f97316')
        ]
    },
    { // 41  Otopark Labirenti: üç sıra, geniş olmayan koridorlar
        nameKey: "level.41.name", parTime: 50,
        start: { x: 150, y: 325, angle: 0 },
        target: { x: 620, y: 325, angle: PI / 2 },
        walls: frame(80, 75, 1120, 575),
        parkedCars: [
            ...perpSlot(620, 325, PI / 2, 20, '#ef4444', '#3b82f6'),
            ...carRow(xr(291, 949, 56), 145, PI / 2),
            ...carRow([291, 347, 403, 459, 515], 325, PI / 2), ...carRow([725, 781, 837, 893, 949], 325, PI / 2),
            ...carRow(xr(291, 949, 56), 505, PI / 2, [515])
        ],
        cones: [],
        movers: []
    },
    { // 42  Çıkmaz Sokak: yukarı çıkan dar sokağın sonuna
        nameKey: "level.42.name", parTime: 40,
        start: { x: 170, y: 430, angle: 0 },
        target: { x: 600, y: 185, angle: -PI / 2 },
        walls: [...frame(80, 95, 1120, 555), { x: 105, y: 120, w: 457, h: 210 }, { x: 638, y: 120, w: 457, h: 210 }],
        parkedCars: [pcar(330, 505, 0, '#ef4444'), pcar(420, 352, 0, '#f59e0b'), pcar(760, 352, 0, '#3b82f6'), pcar(850, 505, 0, '#10b981'), pcar(940, 352, 0, '#a855f7')],
        cones: [cone(545, 342), cone(655, 342)],
        movers: []
    },
    { // 43  Çifte Kavşak
        nameKey: "level.43.name", parTime: 46,
        start: { x: 140, y: 325, angle: 0 },
        target: { x: 810, y: 470, angle: PI / 2 },
        walls: [...frame(60, 95, 1140, 555),
            { x: 85, y: 120, w: 245, h: 130 }, { x: 450, y: 120, w: 300, h: 130 }, { x: 870, y: 120, w: 245, h: 130 },
            { x: 85, y: 400, w: 245, h: 130 }, { x: 450, y: 400, w: 300, h: 130 }, { x: 870, y: 400, w: 245, h: 130 }],
        parkedCars: [pcar(250, 275, 0, '#ec4899'), pcar(600, 375, 0, '#8b5cf6'), pcar(1000, 275, PI, '#f59e0b')],
        cones: [cone(770, 418), cone(850, 418)],
        movers: [
            mover(355, 170, 0, 1.0, 355, 355, 165, 365, '#eab308'),
            mover(425, 360, 0, -1.0, 425, 425, 165, 365, '#14b8a6'),
            mover(780, 170, 0, 1.0, 780, 780, 165, 365, '#06b6d4'),
            mover(840, 360, 0, -1.0, 840, 840, 165, 365, '#f97316')
        ]
    },
    { // 44  Şehir Merkezi II
        nameKey: "level.44.name", parTime: 46,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 900, y: 366, angle: 0 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks(), { x: 575, y: 300, w: 50, h: 50 }],
        // c=36: kavşak koridorundan görünür gövdeyle paralel park çözümü.
        parkedCars: [...parSlot(900, 366, 0, 36, '#ef4444', '#f59e0b'), pcar(330, 275, 0, '#ec4899')],
        cones: [],
        movers: [
            mover(548, 170, 0, 1.05, 548, 548, 165, 365, '#eab308'),
            mover(652, 360, 0, -1.05, 652, 652, 165, 365, '#14b8a6'),
            mover(880, 285, 0.9, 0, 720, 1040, 285, 285, '#06b6d4')
        ]
    },
    { // 45  Usta Paralel II
        nameKey: "level.45.name", parTime: 42,
        start: { x: 170, y: 190, angle: 0 },
        target: { x: 700, y: 455, angle: 0 },
        walls: [...frame(80, 110, 1120, 540), { x: 300, y: 250, w: 795, h: 25 }],
        parkedCars: [
            // c=30: 78x38 gövde kutusuyla çift paralel park çözümü.
            ...parSlot(700, 455, 0, 30, '#ef4444', '#f59e0b'),
            pcar(520, 455, 0, '#10b981'), pcar(430, 455, 0, '#3b82f6'), pcar(340, 455, 0, '#a855f7'),
            pcar(880, 455, 0, '#ec4899'), pcar(970, 455, 0, '#eab308')
        ],
        cones: [],
        movers: [mover(900, 318, -1.1, 0, 200, 1050, 318, 318, '#06b6d4')]
    },
    { // 46  Kolonlu Garaj
        nameKey: "level.46.name", parTime: 46,
        start: { x: 150, y: 450, angle: 0 },
        target: { x: 585, y: 172, angle: -PI / 2 },
        walls: [...frame(80, 95, 1120, 555), ...[330, 500, 670, 840].map(x => ({ x, y: 310, w: 30, h: 30 }))],
        parkedCars: [
            ...perpSlot(585, 172, -PI / 2, 18, '#ef4444', '#3b82f6'),
            ...carRow([258, 314, 370, 426, 482], 172, PI / 2), ...carRow([688, 744, 800, 856, 912], 172, PI / 2),
            ...carRow(xr(258, 912, 56), 485, PI / 2)
        ],
        cones: [],
        movers: [mover(600, 245, 1.0, 0, 200, 1000, 245, 245, '#eab308')]
    },
    { // 47  Duba Labirenti
        nameKey: "level.47.name", parTime: 46,
        start: { x: 170, y: 460, angle: 0 },
        target: { x: 1000, y: 200, angle: -PI / 2 },
        walls: frame(80, 95, 1120, 555),
        parkedCars: perpSlot(1000, 200, -PI / 2, 18, '#ef4444', '#10b981'),
        cones: [
            ...xr(135, 400, 44).map(y => cone(320, y, 11)),
            ...xr(260, 525, 44).map(y => cone(500, y, 11)),
            ...xr(135, 400, 44).map(y => cone(680, y, 11)),
            ...xr(260, 525, 44).map(y => cone(860, y, 11))
        ],
        movers: []
    },
    { // 48  Kalabalık Cadde
        nameKey: "level.48.name", parTime: 50,
        start: { x: 170, y: 325, angle: 0 },
        target: { x: 600, y: 470, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks()],
        parkedCars: [...perpSlot(600, 470, PI / 2, 22, '#ef4444', '#8b5cf6'), pcar(330, 275, 0, '#ec4899'), pcar(820, 375, 0, '#f59e0b')],
        cones: [],
        movers: [
            mover(565, 170, 0, 1.1, 565, 565, 165, 365, '#eab308'),
            mover(635, 360, 0, -1.1, 635, 635, 165, 365, '#14b8a6'),
            mover(900, 285, -0.95, 0, 720, 1040, 285, 285, '#06b6d4'),
            mover(300, 285, 0.9, 0, 150, 450, 285, 285, '#f97316')
        ]
    },
    { // 49  Son Sınav
        nameKey: "level.49.name", parTime: 46,
        start: { x: 150, y: 470, angle: 0 },
        target: { x: 640, y: 190, angle: -PI / 2 },
        walls: frame(80, 95, 1120, 555),
        parkedCars: [
            ...perpSlot(640, 190, -PI / 2, 16, '#ef4444', '#3b82f6'),
            ...carRow([262, 318, 374, 430, 486, 542], 190, PI / 2), ...carRow([738, 794, 850, 906, 962], 190, PI / 2),
            pcar(300, 310, 0, '#f59e0b'), pcar(520, 360, 0, '#10b981'), pcar(850, 330, 0, '#a855f7')
        ],
        cones: [cone(600, 262), cone(680, 262)],
        // Mover lane kept clear of the player spawn (150, 470): 50-unit
        // centre distance > 19 + 15.5 half-widths, so idling never crashes.
        movers: [mover(600, 420, 1.0, 0, 200, 1000, 420, 420, '#14b8a6')]
    },
    { // 50  Efsane Final
        nameKey: "level.50.name", parTime: 50,
        start: { x: 1030, y: 352, angle: PI },
        target: { x: 600, y: 470, angle: PI / 2 },
        walls: [...frame(80, 95, 1120, 555), ...crossBlocks(), { x: 575, y: 300, w: 50, h: 50 }],
        parkedCars: [...perpSlot(600, 470, PI / 2, 16, '#ef4444', '#8b5cf6'), pcar(330, 275, 0, '#ec4899')],
        cones: [],
        movers: [
            mover(548, 170, 0, 1.15, 548, 548, 165, 365, '#eab308'),
            mover(652, 360, 0, -1.15, 652, 652, 165, 365, '#14b8a6'),
            mover(780, 285, -0.95, 0, 720, 1040, 285, 285, '#06b6d4')
        ]
    }
];

// Park yerleri zorluk basamağına göre daralır: boyut + park toleransı
const TIERS = [
    { w: 105, h: 56, d: 24, a: 0.22 },  // 1-4
    { w: 100, h: 52, d: 20, a: 0.20 },  // 5-8
    { w: 96,  h: 50, d: 16, a: 0.17 },  // 9-12
    { w: 92,  h: 46, d: 13, a: 0.14 },  // 13-16
    { w: 92,  h: 44, d: 12, a: 0.12 },  // 17-20
    { w: 90,  h: 42, d: 11, a: 0.11 },  // 21-24
    { w: 88,  h: 40, d: 10, a: 0.10 },  // 25-30
    { w: 86,  h: 38, d: 9,  a: 0.09 },  // 31-40
    { w: 86,  h: 38, d: 8,  a: 0.08 }   // 41-50
];
LEVELS.forEach((lv, i) => {
    const tr = TIERS[i < 16 ? Math.floor(i / 4) : i < 20 ? 4 : i < 24 ? 5 : i < 30 ? 6 : i < 40 ? 7 : 8];
    lv.target.w = tr.w; lv.target.h = tr.h;
    lv.target.tolD = tr.d; lv.target.tolA = tr.a;
});

// 36. bölüm ("Yılan Sokak") istisnası: üç şeritli düzeni 31-40 basamağının
// varsayılanından (tolD=9, tolA=0.09) daha affedici olsun — oyuncu yarım araç
// boyu kaçırsa bile park saysın. Yalnızca bu bölümü etkiler.
LEVELS[35].target.tolD = 14;
LEVELS[35].target.tolA = 0.13;

// Görünür gövde kutusu (78x38, eski 74x34) tolerans doğrulamasını daralttı:
// bu bölümlerde hedefin çevresindeki boş pay, tier varsayılanından küçük.
// tolD, ölçülen açıklığa indirildi (eski → yeni tablosu docs'ta).
LEVELS[13].target.tolD = 10; // L14: latSlack 10 (eski 13)
LEVELS[17].target.tolD = 11; // L18: latSlack 11 (eski 12)
LEVELS[19].target.tolD = 10; // L20: latSlack 10 (eski 12)
LEVELS[22].target.tolD = 9; // L23: latSlack 9 (eski 11)
LEVELS[25].target.tolD = 9; // L26: lonSlack 9 (eski 10)
LEVELS[28].target.tolD = 8; // L29: latSlack 8 (eski 10)
LEVELS[29].target.tolD = 8; // L30: latSlack 8 (eski 10)
LEVELS[38].target.tolD = 8; // L39: latSlack 8 (eski 9)
LEVELS[48].target.tolD = 7; // L49: latSlack 7 (eski 8)
LEVELS[49].target.tolD = 7; // L50: latSlack 7 (eski 8)

// ==========================================
// BÖLÜM DEKORU: şerit çizgileri, yaya geçidi, tabela, ışık, kasis, bariyer
// paint: yol üstü boyalar | props: 3D nesneler (hepsi kaldırım üstünde ya da yol kenarında)
// ==========================================
const crossPaint = (southZebra) => [
    ['path', [[140, 325], [452, 325]]], ['path', [[748, 325], [1075, 325]]],
    ['path', [[600, 128], [600, 200]]], ['path', [[600, southZebra ? 458 : 440], [600, 522]]],
    ['zebra', 462, 252, 44, 146, 'x'], ['zebra', 694, 252, 44, 146, 'x'], ['zebra', 527, 206, 146, 40, 'y'],
    ['rect', 454, 327, 5, 70], ['rect', 741, 253, 5, 70], ['rect', 527, 200, 70, 5],
    ['arrow', 360, 362, 0], ['arrow', 860, 288, PI], ['arrow', 565, 160, PI / 2]
];
const crossProps = [
    ['stop', 519, 408, PI], ['light', 519, 242, PI, 'r'],
    ['stop', 681, 242, 0], ['light', 681, 408, 0, 'g'],
    ['light', 519, 214, -PI / 2, 'r']
];
const D = (n, paint, props) => { LEVELS[n - 1].decor = { paint: paint || [], props: props || [] }; };
D(1, [['path', [[140, 325], [865, 325]]], ['arrow', 330, 265, 0], ['arrow', 600, 385, 0]],
    [['sign', 'work', 820, 198, PI / 2], ['sign', 'work', 870, 452, -PI / 2]]);
D(2, [['path', [[140, 225], [300, 225], [300, 385], [640, 385], [1075, 385]]]],
    [['sign', 'oneway', 300, 119, PI / 2], ['sign', 'nopark', 1010, 520, -PI / 2]]);
D(3, [['path', [[140, 330], [1075, 330]]], ['arrow', 260, 440, 0]],
    [['gate', 135, 395, 0], ['sign', 'ped', 500, 106, PI / 2]]);
D(4, [['path', [[140, 290], [1075, 290]]], ['arrow', 300, 400, 0]],
    [['sign', 'nopark', 1020, 508, -PI / 2], ['sign', 'oneway', 340, 132, PI / 2]]);
D(5, [['path', [[1075, 265], [560, 265], [560, 470], [200, 470]]]],
    [['sign', 'work', 640, 126, PI / 2], ['sign', 'work', 640, 528, -PI / 2]]);
D(6, [['path', [[140, 450], [295, 450], [295, 200], [560, 200], [560, 450], [850, 450], [850, 200], [1075, 200]]]],
    [['sign', 'oneway', 560, 118, PI / 2], ['sign', 'work', 560, 538, -PI / 2]]);
D(7, [['path', [[140, 440], [560, 440], [560, 300], [1075, 300]]], ['arrow', 300, 470, 0]],
    [['sign', 'nopark', 400, 540, -PI / 2], ['sign', 'oneway', 300, 108, PI / 2]]);
D(8, [['path', [[140, 215], [935, 215], [935, 430], [520, 430]]], ['arrow', 600, 215, 0]],
    [['sign', 'oneway', 500, 118, PI / 2], ['sign', 'work', 960, 548, -PI / 2]]);
D(9, [['path', [[140, 325], [995, 325]]]],
    [['sign', 'work', 300, 138, PI / 2], ['sign', 'work', 300, 512, -PI / 2], ['chev', 205, 270, 0], ['chev', 205, 380, 0]]);
D(10, [['path', [[140, 325], [925, 325]]], ['zebra', 330, 128, 60, 394, 'x']],
    [['bump', 440, 325, 390, PI / 2], ['sign', 'ped', 360, 114, PI / 2], ['sign', 'ped', 360, 536, -PI / 2]]);
D(11, crossPaint(false), [...crossProps, ['sign', 'ped', 470, 242, PI]]);
D(12, [['path', [[140, 230], [600, 230], [600, 420]]], ['arrow', 330, 230, 0]],
    [['chev', 560, 330, PI / 2], ['sign', 'work', 300, 118, PI / 2]]);
D(13, [['path', [[140, 325], [1075, 325]]], ['zebra', 410, 252, 60, 146, 'x'], ['zebra', 670, 252, 60, 146, 'x'],
       ['rect', 402, 327, 5, 70], ['rect', 727, 253, 5, 70]],
    [['sign', 'ped', 440, 114, PI / 2], ['sign', 'ped', 700, 536, -PI / 2], ['light', 440, 530, -PI / 2, 'r'], ['light', 700, 108, PI / 2, 'g']]);
D(14, [['path', [[140, 325], [1075, 325]]], ['arrow', 300, 290, 0], ['arrow', 880, 360, PI]],
    [['gate', 128, 262, 0], ['sign', 'oneway', 200, 106, PI / 2]]);
D(15, [['path', [[1075, 190], [140, 190]]], ['path', [[1075, 365], [140, 365]]], ['arrow', 800, 190, PI]],
    [['sign', 'nopark', 800, 512, -PI / 2], ['sign', 'ped', 640, 118, PI / 2]]);
D(16, [['path', [[140, 185], [212, 185], [212, 450], [452, 450], [452, 190], [705, 190], [705, 320], [955, 320]]]],
    [['sign', 'work', 460, 556, -PI / 2], ['chev', 330, 410, 0]]);
D(17, crossPaint(true).concat([['zebra', 527, 410, 146, 40, 'y'], ['rect', 603, 450, 70, 5]]),
    [...crossProps, ['stop', 681, 430, PI / 2], ['sign', 'ped', 470, 242, PI], ['sign', 'nopark', 1050, 407, PI / 2]]);
D(18, [['path', [[140, 455], [300, 455], [300, 250], [560, 250], [560, 440], [880, 440], [880, 235]]]],
    [['sign', 'work', 520, 118, PI / 2], ['chev', 235, 300, 0], ['sign', 'oneway', 880, 556, -PI / 2]]);

// --- Bölüm 19-30 dekoru ---
const crossEastStart = (south) => crossPaint(south).map(p => p[0] === 'arrow' ? p : p);
D(19, crossPaint(false), [...crossProps, ['sign', 'nopark', 250, 408, PI / 2], ['sign', 'ped', 470, 242, PI]]);
D(20, [['path', [[140, 460], [420, 460], [420, 180], [640, 180], [640, 460], [900, 460], [900, 250]]]],
    [['sign', 'oneway', 420, 540, -PI / 2], ['sign', 'work', 640, 118, PI / 2]]);
D(21, [['path', [[140, 200], [200, 200], [200, 325], [1020, 325], [1020, 400]]]],
    [['sign', 'nopark', 700, 262, PI / 2], ['sign', 'oneway', 500, 388, -PI / 2], ['sign', 'work', 170, 118, PI / 2]]);
D(22, [['path', [[140, 220], [300, 270], [500, 270], [700, 270], [900, 270], [960, 345]]]],
    [['chev', 220, 330, 0], ['chev', 900, 220, PI], ['sign', 'work', 600, 138, PI / 2]]);
D(23, [['path', [[140, 325], [1075, 325]]], ['arrow', 300, 262, 0], ['arrow', 960, 390, PI]],
    [['gate', 128, 262, 0], ['sign', 'oneway', 200, 106, PI / 2]]);
D(24, crossPaint(false).slice(0, 4).concat(crossPaint(false).slice(4)), [...crossProps, ['sign', 'oneway', 600, 330, PI / 2]]);
D(25, [['path', [[140, 200], [1075, 200]]], ['arrow', 300, 250, 0]],
    [['sign', 'ped', 470, 330, -PI / 2], ['sign', 'nopark', 740, 330, -PI / 2]]);
D(26, [['path', [[140, 190], [250, 190], [250, 315], [1075, 315]]], ['arrow', 700, 390, PI]],
    [['sign', 'nopark', 880, 534, -PI / 2], ['sign', 'ped', 450, 120, PI / 2], ['bump', 1000, 345, 150, PI / 2]]);
D(27, [['path', [[140, 460], [410, 460], [410, 185], [590, 185], [590, 460], [770, 460], [770, 185], [950, 185], [950, 325], [1060, 325]]]],
    [['sign', 'work', 410, 540, -PI / 2], ['sign', 'oneway', 590, 118, PI / 2]]);
D(28, crossPaint(false), [...crossProps, ['sign', 'ped', 470, 242, PI], ['sign', 'nopark', 1060, 407, PI / 2]]);
D(29, [['path', [[140, 450], [1075, 450]]], ['arrow', 300, 290, 0], ['arrow', 960, 290, PI]],
    [['sign', 'ped', 420, 106, PI / 2], ['chev', 650, 300, -PI / 2], ['sign', 'work', 1000, 542, -PI / 2]]);
D(30, crossPaint(false), [...crossProps, ['sign', 'ped', 470, 242, PI]]);

// --- Bölüm 31-50 dekoru ---
const topSign = (kind, x, y0 = 114) => ['sign', kind, x, y0, PI / 2];
const botSign = (kind, x, y1 = 536) => ['sign', kind, x, y1, -PI / 2];
D(31, [['path', [[140, 255], [1075, 255]]], ['path', [[140, 395], [1075, 395]]], ['arrow', 250, 325, 0]], [topSign('ped', 240), botSign('oneway', 240), ['gate', 128, 262, 0]]);
D(32, [['path', [[140, 200], [930, 200], [930, 330]]], ['arrow', 300, 200, 0]], [topSign('work', 300), ['sign', 'nopark', 560, 292, -PI / 2]]);
D(33, crossPaint(false), [...crossProps, ['sign', 'nopark', 250, 408, PI / 2], ['sign', 'ped', 470, 242, PI]]);
D(34, crossPaint(false), crossProps);
D(35, [['path', [[140, 460], [410, 460], [410, 180], [590, 180], [590, 460], [770, 460], [770, 180], [950, 180], [950, 260]]]], [botSign('work', 410), topSign('oneway', 590)]);
D(36, [['path', [[140, 165], [840, 165], [840, 315], [250, 315], [250, 476], [860, 476]]]], [topSign('oneway', 500, 94), ['sign', 'work', 600, 556, -PI / 2]]);
D(37, [['path', [[140, 330], [1075, 330]]], ['arrow', 300, 400, 0]], [topSign('ped', 600, 129), botSign('nopark', 240, 521)]);
D(38, [['path', [[140, 325], [1075, 325]]], ['zebra', 500, 320, 40, 80, 'y']], [topSign('ped', 520), botSign('work', 520)]);
D(39, [['path', [[140, 325], [140, 180], [1000, 180], [1000, 480], [140, 480]]]], [topSign('oneway', 600), botSign('nopark', 300)]);
D(40, [['path', [[140, 325], [1075, 325]]]], [['bump', 430, 325, 420, PI / 2], ['bump', 610, 325, 420, PI / 2], topSign('work', 200), botSign('work', 200)]);
D(41, [['path', [[140, 325], [260, 325]]], ['arrow', 200, 400, 0]], [topSign('oneway', 200, 94), botSign('ped', 200, 556)]);
D(42, [['path', [[140, 430], [1075, 430]]], ['arrow', 250, 395, 0]], [['sign', 'oneway', 300, 325, -PI / 2], botSign('work', 600)]);
D(43, [['path', [[100, 325], [1100, 325]]], ['zebra', 290, 252, 36, 146, 'x'], ['zebra', 704, 252, 36, 146, 'x']],
    [['light', 324, 242, PI, 'r'], ['stop', 324, 408, PI], ['light', 876, 408, 0, 'g'], ['stop', 876, 242, 0], ['sign', 'ped', 470, 130, PI / 2]]);
D(44, crossPaint(false), [...crossProps, ['sign', 'oneway', 600, 322, PI / 2]]);
D(45, [['path', [[140, 190], [250, 190], [250, 360], [1075, 360]]]], [topSign('nopark', 500, 129), botSign('ped', 460, 521)]);
D(46, [['path', [[140, 325], [1075, 325]]], ['arrow', 250, 450, 0]], [topSign('oneway', 200), botSign('ped', 200)]);
D(47, [['path', [[140, 325], [250, 325]]]], [topSign('work', 200), botSign('work', 960)]);
D(48, crossPaint(false), [...crossProps, ['sign', 'ped', 470, 242, PI]]);
D(49, [['path', [[140, 400], [1075, 400]]]], [topSign('ped', 200), botSign('nopark', 900)]);
D(50, crossPaint(false), crossProps);





export {
  LEVELS,
  TIERS,
  frame,
  pcar,
  cone,
  mover,
  crossBlocks,
  perpSlot,
  parSlot,
  carRow,
  xr,
  crossPaint,
  crossProps,
  COLS,
  PI
};
