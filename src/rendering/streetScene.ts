// @ts-nocheck
/* eslint-disable */
/**
 * Street & city scenery renderer, ported verbatim from the tested reference
 * (`assetsofgame/harita_paketi/road_scenery.js`).
 *
 * Single source of truth: every 3D mesh here is built from the SAME 2D level
 * arrays the collision code consumes (walls / parkedCars / cones / decor), so a
 * visual can never desync from its collision box.
 *
 * All decorative objects (buildings, trees, lamps, signs, hedges, fences) are
 * deliberately NOT part of the collision list — collision is 2D rectangles only.
 */
import * as THREE from 'three';
import { to3DX, to3DZ, SCALE_3D } from '../content/street/streetConstants';
const PX = 1.9; // asfalt dokusunda fizik birimi başına piksel
const LINE = '#f6f6ef';
const std = (color, rough = 0.85, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const flat = (color) => new THREE.MeshBasicMaterial({ color });
const M = {
    sideTop: std(0xbdbdb4), curb: std(0x8c8c85), grass: std(0x7fb95f, 1), hedge: std(0x3f7a30, 1),
    concrete: std(0xdedbd3, 0.9), red: std(0xe4505c, 0.6), white: std(0xf4f4ee, 0.7),
    pole: std(0x4a4f55, 0.6, 0.3), poleLight: std(0x98a0a8, 0.5, 0.4),
    trunk: std(0x7a5836, 1), leaf1: std(0x5aa83e, 1), leaf2: std(0x3f8a30, 1),
    lampHead: flat(0xfff1b8), tlBody: std(0x2e3338, 0.6), tlRed: flat(0xe4505c), tlYel: flat(0xf4c430),
    tlGrn: flat(0x4cc85a), tlDim: flat(0x5b6168), orange: std(0xe8862a, 0.6), black: std(0x24282c, 0.8),
    roof: std(0x8e8a84, 0.9)
};
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const ICO = new THREE.IcosahedronGeometry(1, 0);
const PLANE = new THREE.PlaneGeometry(1, 1);

let disposables = [];
const track = (o) => { disposables.push(o); return o; };
function disposeLevel() { disposables.forEach(o => o.dispose && o.dispose()); disposables = []; }

function rng(seed) {
    let a = seed >>> 0;
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

function box(parent, mat, sx, sy, sz, x, y, z, shadow = true) {
    const m = new THREE.Mesh(BOX, mat);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true;
    parent.add(m); return m;
}
function cyl(parent, mat, r, h, x, y, z, shadow = true) {
    const m = new THREE.Mesh(CYL, mat);
    m.scale.set(r, h, r); m.position.set(x, y, z);
    m.castShadow = shadow; parent.add(m); return m;
}

// ---------- Doku üreticileri (bir kez) ----------
const texCache = {};
function canvasTex(key, w, h, draw, repeat) {
    if (texCache[key]) return texCache[key];
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    texCache[key] = t; return t;
}
const facade = () => canvasTex('facade', 64, 64, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#7e9db4';
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) g.fillRect(6 + c * 20, 8 + r * 28, 12, 16);
    g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, 0, w, 3);
}, true);
const grassTex = () => canvasTex('grass', 128, 128, (g, w, h) => {
    g.fillStyle = '#7fb95f'; g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 500; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,40,0,0.10)'; g.fillRect(r() * w, r() * h, 2, 3); }
}, true);

function signTex(kind) {
    return canvasTex('sign_' + kind, 128, 128, (g) => {
        const ctr = 64;
        const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
        g.textAlign = 'center'; g.textBaseline = 'middle';
        if (kind === 'p' || kind === 'ped' || kind === 'oneway') {
            g.fillStyle = '#f4f4ee'; rr(4, 4, 120, 120, 14); g.fill();
            g.fillStyle = kind === 'p' ? '#1c8fc3' : '#1593c8'; rr(10, 10, 108, 108, 10); g.fill();
            g.fillStyle = '#fff';
            if (kind === 'p') { g.font = 'bold 84px Arial'; g.fillText('P', ctr, ctr + 4); }
            else if (kind === 'oneway') { g.fillRect(56, 44, 16, 62); g.beginPath(); g.moveTo(64, 18); g.lineTo(90, 52); g.lineTo(38, 52); g.fill(); }
            else {
                g.beginPath(); g.moveTo(64, 18); g.lineTo(108, 100); g.lineTo(20, 100); g.closePath(); g.fill();
                g.fillStyle = '#111'; g.beginPath(); g.arc(64, 54, 6, 0, 7); g.fill();
                g.strokeStyle = '#111'; g.lineWidth = 6; g.lineCap = 'round';
                g.beginPath(); g.moveTo(64, 60); g.lineTo(64, 78); g.moveTo(64, 66); g.lineTo(52, 76); g.moveTo(64, 66); g.lineTo(76, 76); g.moveTo(64, 78); g.lineTo(54, 92); g.moveTo(64, 78); g.lineTo(74, 92); g.stroke();
            }
        } else if (kind === 'stop') {
            const oct = (rad, col) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; g.lineTo(ctr + Math.cos(a) * rad, ctr + Math.sin(a) * rad); } g.closePath(); g.fill(); };
            oct(62, '#f4f4ee'); oct(55, '#e4505c');
            g.fillStyle = '#fff'; g.font = 'bold 34px Arial'; g.fillText('STOP', ctr, ctr + 2);
        } else if (kind === 'nopark') {
            g.fillStyle = '#e4505c'; g.beginPath(); g.arc(ctr, ctr, 60, 0, 7); g.fill();
            g.fillStyle = '#1c8fc3'; g.beginPath(); g.arc(ctr, ctr, 49, 0, 7); g.fill();
            g.strokeStyle = '#e4505c'; g.lineWidth = 12; g.beginPath(); g.moveTo(30, 98); g.lineTo(98, 30); g.stroke();
        } else if (kind === 'work') {
            const tri = (inset, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(ctr, 6 + inset); g.lineTo(122 - inset, 110 - inset * 0.6); g.lineTo(6 + inset, 110 - inset * 0.6); g.closePath(); g.fill(); };
            tri(0, '#e4505c'); tri(10, '#f6c928');
            g.fillStyle = '#222'; g.beginPath(); g.arc(58, 62, 7, 0, 7); g.fill();
            g.strokeStyle = '#222'; g.lineWidth = 7; g.lineCap = 'round';
            g.beginPath(); g.moveTo(58, 70); g.lineTo(58, 88); g.moveTo(58, 76); g.lineTo(76, 88); g.moveTo(58, 88); g.lineTo(48, 102); g.moveTo(58, 88); g.lineTo(70, 102); g.stroke();
        }
    });
}
const chevTex = () => canvasTex('chev', 256, 80, (g, w, h) => {
    g.fillStyle = '#e8ecef'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e4505c'; g.lineWidth = 16;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(24 + i * 42, 4); g.lineTo(54 + i * 42, h / 2); g.lineTo(24 + i * 42, h - 4); g.stroke(); }
    g.strokeStyle = '#9aa1a9'; g.lineWidth = 6; g.strokeRect(0, 0, w, h);
});

// ---------- Props ----------
function addSign(parent, kind, x, y, faceAng, baseY = 0.32) {
    const g = new THREE.Group();
    cyl(g, M.poleLight, 0.07, 4.2, 0, 2.1, 0);
    const size = 1.7;
    const m = new THREE.Mesh(PLANE, new THREE.MeshBasicMaterial({ map: signTex(kind), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }));
    m.scale.set(size, size, 1); m.position.set(0, 4.15, 0.06); m.castShadow = true;
    g.add(m);
    g.position.set(to3DX(x), baseY, to3DZ(y));
    g.rotation.y = Math.PI / 2 - faceAng;
    parent.add(g);
}
function addTrafficLight(parent, x, y, faceAng, state, baseY = 0.32) {
    const g = new THREE.Group();
    cyl(g, M.pole, 0.1, 5.2, 0, 2.6, 0);
    box(g, M.tlBody, 0.62, 1.9, 0.5, 0, 5.1, 0);
    const cols = [[M.tlRed, 'r'], [M.tlYel, 'y'], [M.tlGrn, 'g']];
    cols.forEach(([mat, k], i) => {
        const on = (state === k);
        const l = new THREE.Mesh(PLANE, on ? mat : M.tlDim);
        l.scale.set(0.38, 0.38, 1); l.position.set(0, 5.62 - i * 0.52, 0.26);
        g.add(l);
    });
    g.position.set(to3DX(x), baseY, to3DZ(y));
    g.rotation.y = Math.PI / 2 - faceAng;
    parent.add(g);
}
function addLamp(parent, x, y, towardAng, baseY = 0.32) {
    const g = new THREE.Group();
    cyl(g, M.pole, 0.1, 6.4, 0, 3.2, 0);
    box(g, M.pole, 1.8, 0.1, 0.1, 0.9, 6.4, 0, false);
    box(g, M.lampHead, 0.7, 0.14, 0.34, 1.7, 6.32, 0, false);
    g.position.set(to3DX(x), baseY, to3DZ(y));
    g.rotation.y = -towardAng;
    parent.add(g);
}
function addTree(parent, x, y, s, baseY = 0.32, r = Math.random) {
    const g = new THREE.Group();
    cyl(g, M.trunk, 0.16 * s, 1.6 * s, 0, 0.8 * s, 0);
    const a = new THREE.Mesh(ICO, r() > 0.5 ? M.leaf1 : M.leaf2); a.scale.set(1.15 * s, 1.0 * s, 1.15 * s); a.position.y = 2.2 * s; a.castShadow = true;
    const b = new THREE.Mesh(ICO, M.leaf1); b.scale.set(0.8 * s, 0.75 * s, 0.8 * s); b.position.set(0.15 * s, 3.1 * s, 0.1 * s); b.castShadow = true;
    g.add(a, b);
    g.position.set(to3DX(x), baseY, to3DZ(y));
    parent.add(g);
}
function addBump(parent, x, y, len, axisAng) {
    const g = new THREE.Group();
    const L = len * SCALE_3D, n = Math.max(2, Math.round(L / 1.1));
    for (let i = 0; i < n; i++) {
        box(g, i % 2 ? M.black : M.orange, 1.7, 0.16, L / n, 0, 0.1, -L / 2 + (i + 0.5) * (L / n), false);
    }
    g.position.set(to3DX(x), 0, to3DZ(y));
    g.rotation.y = Math.PI / 2 - axisAng; // yerel z ekseni -> axisAng yönü
    parent.add(g);
}
function addChevron(parent, x, y, faceAng, baseY = 0) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(PLANE, new THREE.MeshBasicMaterial({ map: chevTex(), side: THREE.DoubleSide }));
    m.scale.set(3.4, 1.1, 1); m.position.set(0, 1.75, 0); m.castShadow = true; g.add(m);
    box(g, M.poleLight, 0.12, 1.3, 0.12, -1.4, 0.65, 0, false); box(g, M.poleLight, 0.12, 1.3, 0.12, 1.4, 0.65, 0, false);
    g.position.set(to3DX(x), baseY, to3DZ(y));
    g.rotation.y = Math.PI / 2 - faceAng;
    parent.add(g);
}
function addGate(parent, x, y, faceAng) {
    const g = new THREE.Group();
    box(g, M.tlBody, 0.9, 1.5, 0.9, 0, 0.75 + 0.32, 0);
    const n = 7, H = 5.6;
    for (let i = 0; i < n; i++) box(g, i % 2 ? M.white : M.red, 0.2, H / n, 0.2, 0, 1.8 + (i + 0.5) * (H / n), 0, false);
    g.position.set(to3DX(x), 0, to3DZ(y));
    g.rotation.y = Math.PI / 2 - faceAng;
    parent.add(g);
}

// ---------- Asfalt dokusu ----------
function paintRoad(lvl, B, maxAnisotropy = 4) {
    const W = Math.ceil((B.x1 - B.x0) * PX), H = Math.ceil((B.y1 - B.y0) * PX);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#74746e'; g.fillRect(0, 0, W, H);
    const r = rng(11);
    for (let i = 0; i < (W * H) / 160; i++) {
        g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
        g.fillRect(r() * W, r() * H, 2 + r() * 3, 2 + r() * 3);
    }
    const X = (x) => (x - B.x0) * PX, Y = (y) => (y - B.y0) * PX;
    g.strokeStyle = LINE; g.fillStyle = LINE; g.lineJoin = 'round';

    const arrow = (x, y, ang) => {
        g.save(); g.translate(X(x), Y(y)); g.rotate(ang); g.scale(PX, PX);
        g.beginPath(); g.moveTo(-16, -3.2); g.lineTo(4, -3.2); g.lineTo(4, -9); g.lineTo(20, 0); g.lineTo(4, 9); g.lineTo(4, 3.2); g.lineTo(-16, 3.2); g.closePath(); g.fill(); g.restore();
    };
    const dec = lvl.decor || {};
    for (const p of (dec.paint || [])) {
        const k = p[0];
        if (k === 'path' || k === 'line') {
            g.setLineDash(k === 'path' ? [20 * PX, 16 * PX] : []);
            g.lineWidth = 2.6 * PX; g.beginPath();
            p[1].forEach((q, i) => i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1])));
            g.stroke(); g.setLineDash([]);
        } else if (k === 'zebra') {
            const [, x, y, w, h, axis] = p, s = 5, gap = 5;
            if (axis === 'x') for (let yy = y + 3; yy + s <= y + h - 2; yy += s + gap) g.fillRect(X(x), Y(yy), w * PX, s * PX);
            else for (let xx = x + 3; xx + s <= x + w - 2; xx += s + gap) g.fillRect(X(xx), Y(y), s * PX, h * PX);
        } else if (k === 'rect') {
            g.fillRect(X(p[1]), Y(p[2]), p[3] * PX, p[4] * PX);
        } else if (k === 'arrow') {
            arrow(p[1], p[2], p[3]);
        }
    }

    // Park çizgileri: park halindeki araçlar ve hedef
    g.lineWidth = 1.8 * PX; g.setLineDash([]);
    const bay = (x, y, ang, w, h) => {
        g.save(); g.translate(X(x), Y(y)); g.rotate(ang);
        g.strokeRect(-w / 2 * PX, -h / 2 * PX, w * PX, h * PX); g.restore();
    };
    for (const q of lvl.parkedCars) bay(q.x, q.y, q.angle, 88, 45);
    bay(lvl.target.x, lvl.target.y, lvl.target.angle, lvl.target.w + 4, lvl.target.h + 3);

    // Yol kenar çizgileri (tüm kaldırım/blok kenarları boyunca)
    g.lineWidth = 2.2 * PX;
    for (const w of lvl.walls) g.strokeRect(X(w.x - 6), Y(w.y - 6), (w.w + 12) * PX, (w.h + 12) * PX);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = maxAnisotropy;
    return track(tex);
}

// ---------- Hedef için P tabelası konumu ----------
function findSignSpot(lvl) {
    const t = lvl.target, ch = Math.cos(t.angle), sh = Math.sin(t.angle);
    const dirs = [[ch, sh, t.w / 2], [-ch, -sh, t.w / 2], [-sh, ch, t.h / 2], [sh, -ch, t.h / 2]];
    const inRect = (px, py, r, m = 0) => px >= r.x + m && px <= r.x + r.w - m && py >= r.y + m && py <= r.y + r.h - m;
    const inCar = (px, py) => lvl.parkedCars.some(q => {
        const dx = px - q.x, dy = py - q.y, c = Math.cos(-q.angle), s = Math.sin(-q.angle);
        return Math.abs(dx * c - dy * s) < q.w / 2 + 2 && Math.abs(dx * s + dy * c) < q.h / 2 + 2;
    });
    let best = null;
    for (const [dx, dy, ext] of dirs) {
        for (let d = ext + 3; d < ext + 160; d += 2) {
            const px = t.x + dx * d, py = t.y + dy * d;
            if (inCar(px, py)) break;
            const w = lvl.walls.find(r => inRect(px, py, r, 0));
            if (w) {
                const qx = px + dx * 4, qy = py + dy * 4;
                if (inRect(qx, qy, w, 1) && (!best || d < best.d)) best = { d, x: qx, y: qy, face: Math.atan2(-dy, -dx) };
                break;
            }
        }
    }
    return best;
}

// ---------- Statik nesne birleştirme (InstancedMesh) ----------
/**
 * Task 7: every tree/lamp/hedge/barrier stripe/curb piece is its own mesh,
 * which cost up to 616 draw calls on the busiest levels. All of them share
 * one of four base geometries (BOX/CYL/ICO/PLANE) and a handful of shared
 * materials, so they can be drawn as InstancedMesh groups instead - same
 * vertices, same materials, identical pixels, one draw call per
 * (geometry x material) pair.
 *
 * Only static prop meshes are batched; buildings, the painted road texture,
 * signs (unique materials) and cars stay untouched.
 */
const SHARED_GEOMETRIES = new Set([BOX, CYL, ICO, PLANE]);
/** Per-instance recreation keeps the exact transform, so the look is identical. */
function batchStaticProps(world) {
    world.updateMatrixWorld(true);
    const worldInverse = new THREE.Matrix4().copy(world.matrixWorld).invert();
    const groups = new Map();
    const victims = [];

    world.traverse((obj) => {
        if (!obj.isMesh || obj.isInstancedMesh) return;
        if (Array.isArray(obj.material)) return;
        if (!SHARED_GEOMETRIES.has(obj.geometry)) return;
        if (obj.morphTargetInfluences && obj.morphTargetInfluences.length) return;
        const key = `${obj.geometry.uuid}|${obj.material.uuid}|${obj.castShadow ? 1 : 0}${obj.receiveShadow ? 1 : 0}`;
        let group = groups.get(key);
        if (!group) {
            group = { geometry: obj.geometry, material: obj.material, castShadow: obj.castShadow, receiveShadow: obj.receiveShadow, matrices: [] };
            groups.set(key, group);
        }
        const rel = new THREE.Matrix4().multiplyMatrices(worldInverse, obj.matrixWorld);
        group.matrices.push(rel);
        victims.push(obj);
    });

    let created = 0;
    for (const group of groups.values()) {
        if (group.matrices.length < 2) continue; // a single mesh is already optimal
        const mesh = new THREE.InstancedMesh(group.geometry, group.material, group.matrices.length);
        for (let i = 0; i < group.matrices.length; i += 1) mesh.setMatrixAt(i, group.matrices[i]);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.castShadow = group.castShadow;
        mesh.receiveShadow = group.receiveShadow;
        mesh.frustumCulled = false; // instances span the whole level
        world.add(mesh);
        created += 1;
    }
    // Remove the originals that made it into a batch (instances now draw them).
    for (const obj of victims) {
        const key = `${obj.geometry.uuid}|${obj.material.uuid}|${obj.castShadow ? 1 : 0}${obj.receiveShadow ? 1 : 0}`;
        const group = groups.get(key);
        if (group && group.matrices.length >= 2) obj.parent && obj.parent.remove(obj);
    }
    return created;
}

// ---------- Ana kurulum ----------
function build(lvl, parent, levelIdx, maxAnisotropy = 4) {
    disposeLevel();
    const r = rng(1000 + levelIdx * 37);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const w of lvl.walls) { x0 = Math.min(x0, w.x); y0 = Math.min(y0, w.y); x1 = Math.max(x1, w.x + w.w); y1 = Math.max(y1, w.y + w.h); }
    const B = { x0, y0, x1, y1 };
    const world = new THREE.Group(); parent.add(world);

    // Asfalt zemin
    const roadTex = paintRoad(lvl, B, maxAnisotropy);
    const roadMesh = new THREE.Mesh(
        track(new THREE.PlaneGeometry((x1 - x0) * SCALE_3D, (y1 - y0) * SCALE_3D)),
        track(new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.95, metalness: 0 }))
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(to3DX((x0 + x1) / 2), 0.012, to3DZ((y0 + y1) / 2));
    roadMesh.receiveShadow = true;
    world.add(roadMesh);

    const SW = 0.32; // kaldırım yüksekliği
    const sideMats = [M.curb, M.curb, M.sideTop, M.curb, M.curb, M.curb];
    const bw = x1 - x0, bh = y1 - y0;
    const lampList = [];

    lvl.walls.forEach((w, wi) => {
        const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
        const w3 = w.w * SCALE_3D, d3 = w.h * SCALE_3D;
        const touches = w.x <= x0 + 0.1 || w.x + w.w >= x1 - 0.1 || w.y <= y0 + 0.1 || w.y + w.h >= y1 - 0.1;
        const isFrame = touches && (w.w >= bw * 0.85 || w.h >= bh * 0.85);
        const minDim = Math.min(w.w, w.h);

        const side = new THREE.Mesh(BOX, sideMats);
        side.scale.set(w3, SW, d3); side.position.set(to3DX(cx), SW / 2, to3DZ(cy));
        side.castShadow = true; side.receiveShadow = true; world.add(side);

        if (isFrame) {
            const horiz = w.w >= w.h;
            const topSide = horiz ? cy < (y0 + y1) / 2 : cx < (x0 + x1) / 2; // üst/sol = -1
            const sgn = topSide ? -1 : 1;
            const hT = 8; // çit kalınlığı (fizik birimi)
            if (horiz) {
                const hy = topSide ? w.y + hT / 2 : w.y + w.h - hT / 2;
                box(world, M.hedge, w3, 1.1, hT * SCALE_3D, to3DX(cx), SW + 0.55, to3DZ(hy));
            } else {
                const hx = topSide ? w.x + hT / 2 : w.x + w.w - hT / 2;
                box(world, M.hedge, hT * SCALE_3D, 1.1, d3, to3DX(hx), SW + 0.55, to3DZ(cy));
            }
            // Sokak lambaları (yola doğru eğik) ve dış ağaçlar
            const len = horiz ? w.w : w.h;
            for (let t = 150; t < len - 60; t += 230) {
                if (horiz) {
                    const px = w.x + t, py = topSide ? w.y + w.h - 7 : w.y + 7;
                    lampList.push([px, py, topSide ? Math.PI / 2 : -Math.PI / 2]);
                } else {
                    const py = w.y + t, px = topSide ? w.x + w.w - 7 : w.x + 7;
                    lampList.push([px, py, topSide ? 0 : Math.PI]);
                }
            }
            for (let t = 40; t < len; t += 120 + r() * 70) {
                if (r() < 0.25) continue;
                const off = 22 + r() * 30;
                if (horiz) addTree(world, w.x + t, topSide ? w.y - off : w.y + w.h + off, 1.0 + r() * 0.6, 0, r);
                else addTree(world, topSide ? w.x - off : w.x + w.w + off, w.y + t, 1.0 + r() * 0.6, 0, r);
            }
        } else if (minDim >= 100) {
            // Şehir bloğu: bina ya da park
            const ins = 7;
            const bwid = (w.w - ins * 2) * SCALE_3D, bdep = (w.h - ins * 2) * SCALE_3D;
            const parkBlock = ((Math.floor(cx / 50) + Math.floor(cy / 50) + levelIdx) % 3) === 0;
            if (parkBlock) {
                const gm = new THREE.Mesh(BOX, new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 1 }));
                gm.material.map = gm.material.map.clone(); gm.material.map.needsUpdate = true; gm.material.map.repeat.set(bwid / 8, bdep / 8);
                track(gm.material.map); track(gm.material);
                gm.scale.set(bwid, 0.08, bdep); gm.position.set(to3DX(cx), SW + 0.04, to3DZ(cy)); gm.receiveShadow = true; world.add(gm);
                const n = Math.max(3, Math.round((w.w * w.h) / 5200));
                for (let i = 0; i < n; i++) addTree(world, w.x + ins + 12 + r() * (w.w - ins * 2 - 24), w.y + ins + 12 + r() * (w.h - ins * 2 - 24), 0.9 + r() * 0.7, SW + 0.08, r);
            } else {
                const hgt = 8 + r() * 5;
                const geo = track(new THREE.BoxGeometry(bwid, hgt, bdep));
                const uv = geo.attributes.uv, su = bdep / 6, sv = hgt / 3.4, su2 = bwid / 6;
                const sc = (s, a, b) => { for (let i = s; i < s + 4; i++) uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b); };
                sc(0, su, sv); sc(4, su, sv); sc(16, su2, sv); sc(20, su2, sv);
                const cols = [0xe0c79c, 0xd68f84, 0x9db8d0, 0xc4bdae, 0xb79ccb, 0x8fc2a2];
                const wallMat = track(new THREE.MeshStandardMaterial({ map: facade(), color: cols[Math.floor(r() * cols.length)], roughness: 0.9 }));
                const b = new THREE.Mesh(geo, [wallMat, wallMat, M.roof, M.roof, wallMat, wallMat]);
                b.position.set(to3DX(cx), SW + hgt / 2, to3DZ(cy)); b.castShadow = true; b.receiveShadow = true; world.add(b);
                // çatı klima kutusu
                box(world, M.concrete, 1.4, 0.5, 1.4, to3DX(cx) + bwid * 0.2, SW + hgt + 0.25, to3DZ(cy) - bdep * 0.15);
            }
        } else {
            // İnce duvar: refüj/beton bariyer (kırmızı-beyaz uyarı bantlı)
            const horiz = w.w >= w.h;
            const L = (horiz ? w.w : w.h) * SCALE_3D, T = Math.min(w.w, w.h) * SCALE_3D * 0.55;
            box(world, M.concrete, horiz ? L : T, 0.85, horiz ? T : L, to3DX(cx), SW + 0.425, to3DZ(cy));
            const n = Math.max(2, Math.round(L / 2.2));
            for (let i = 0; i < n; i++) {
                const off = -L / 2 + (i + 0.5) * (L / n);
                box(world, i % 2 ? M.white : M.red, horiz ? L / n : T * 1.04, 0.3, horiz ? T * 1.04 : L / n, to3DX(cx) + (horiz ? off : 0), SW + 0.85 + 0.15, to3DZ(cy) + (horiz ? 0 : off), false);
            }
        }
    });

    for (const l of lampList) addLamp(world, l[0], l[1], l[2]);

    // Hedef için P tabelası
    const sp = findSignSpot(lvl);
    if (sp) addSign(world, 'p', sp.x, sp.y, sp.face);

    // Bölüme özel dekor (kavşak lambaları, tabelalar, kasis, bariyer, bom)
    const dec = lvl.decor || {};
    for (const p of (dec.props || [])) {
        const k = p[0];
        if (k === 'light') addTrafficLight(world, p[1], p[2], p[3], p[4] || 'g');
        else if (k === 'sign') addSign(world, p[1], p[2], p[3], p[4]);
        else if (k === 'stop') addSign(world, 'stop', p[1], p[2], p[3]);
        else if (k === 'bump') addBump(world, p[1], p[2], p[3], p[4]);
        else if (k === 'chev') addChevron(world, p[1], p[2], p[3]);
        else if (k === 'gate') addGate(world, p[1], p[2], p[3]);
        else if (k === 'tree') addTree(world, p[1], p[2], p[3] || 1, 0.32, r);
    }

    // Task 7: collapse the countless static props into instanced draw calls.
    batchStaticProps(world);
}
export const StreetScene = { build, disposeLevel };
