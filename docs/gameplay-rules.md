# Oyun Kuralları — Çarpışma, Yanma, Kazanma

Bu belge **koda bakılarak** yazıldı: her satır gerçek bir dosya + fonksiyon + (yaklaşık)
satır aralığına işaret eder. Amaç, "çarpma kuralları ve bölümü kaybetme durumları
nerede?" sorusunu tek yerden yanıtlamak.

> Kod satır numaraları zamanla kayabilir. Bölüm numarası verilen bir yer
> değişmişse aynı dosyada fonksiyon adıyla arayın.

---

## Hızlı harita

| Konu | Dosya | Fonksiyon / sembol |
|---|---|---|
| Çarpışma şekli (OBB) ve SAT derinliği | `src/content/roads/geometry2d.ts` | `getCorners`, `checkOBBCollision`, `getOBBMTV`, `getOBBOverlapDepth` |
| Çarpışma sabitleri (eşikler) | `src/content/street/streetConstants.ts` | `CRASH_CLOSING_SPEED`, `HARD_PENETRATION_DEPTH`, `SCRAPE_CRASH_SECONDS`, `DEPENETRATION_CAP`, `STUCK_TIMEOUT_SECONDS`, `COLLISION_GRAZE_DEPTH`, `CAR_2D_TOUCH_IMPACT_SPEED` |
| Fizik sabitleri (hız, direksiyon, fren) | `src/gameplay/RoadGameplay.ts` | `PHYS` (~95-103), `REQUIRED_PARK_TIME` (~93) |
| Entegrasyon + çarpışma yanıtı (kayma) | `src/gameplay/RoadGameplay.ts` | `update()` — "integrate" bloğu (~280-383) |
| Gerçek çarpma kararı (kapanma hızı) | `src/gameplay/RoadGameplay.ts` | `update()` → `closingSpeed()` (~343-356; tanım ~581-598) |
| Derin penetrasyon kuralı | `src/gameplay/RoadGameplay.ts` | `update()` → `hardImpact` (~325-334) |
| Sürekli sürtünme kuralı | `src/gameplay/RoadGameplay.ts` | `update()` → "continuous-scrape crash" (~423-452) |
| Yumuşak dışarı itme + yaw vetosu | `src/gameplay/RoadGameplay.ts` | `update()` → "resting contact" (~385-421) |
| Sıkışma güvenlik ağı + toast | `src/gameplay/RoadGameplay.ts` | `update()` → "stuck safety net" (~454-484), `onStuck` |
| Temas listesi / MTV | `src/gameplay/RoadGameplay.ts` | `staticContacts()` (~515), `maxStaticDepth()`, `carCornersAt()` |
| Kaza/temas sayacı | `src/gameplay/RoadGameplay.ts` | `handleCollision()` (~709), `registerGraze()` (~757) |
| Park hedefi (kazanma) | `src/gameplay/RoadGameplay.ts` | `updateObjective()` (~764-799) |
| Yıldız hesabı (road) | `src/gameplay/RoadGameplay.ts` | `starsFor()` (~801-806) |
| Park hedefi (JSON haritalar) | `src/gameplay/ParkingObjective.ts` | `ParkingObjective.update()` |
| Yıldız hesabı (JSON haritalar) | `src/gameplay/ScoringSystem.ts` | `ScoringSystem.finalize()` |
| Kaza → olay → yeniden başlatma | `src/core/GameEngine.ts` | `onCollision` (~778-790), `pendingRestart`, `fixedUpdate()` (~1131-1140) |
| Kaza mesajları + banner | `src/main.ts` | `showCrashWarning()` (~73-84), `level:failed` handler (~459-470) |
| Bölüm verisi | `src/content/street/levelsData.ts` | `LEVELS`, `TIERS`, `frame`, `pcar`, `perpSlot`, `carRow` |
| Bölüm adaptörü (kopya + yardımcılar) | `src/content/roads/levels.ts` | `roadLevelAt`, `RoadLevel` |
| Vites kuralları (D↔R için durma şartı) | `src/input/gearRules.ts` | `GEAR_SWAP_SPEED_LIMIT`, `requestGear()` |
| Hata ayıklama | `src/core/GameEngine.ts`, `src/gameplay/RoadGameplay.ts` | `?debug=1`, `?debug=colliders`, `__roadDebug`, `console.info('[road] …')` |

---

## 1. Çarpışma kuralları

### 1.1 Çarpışma tespiti (SAT / OBB)

`src/content/roads/geometry2d.ts`

- `getCorners(cx, cy, w, h, angle)` — bir kutunun 4 köşesi (2D, y aşağı).
- `checkOBBCollision(a, b)` — iki kutu kesişiyor mu? (Ayrık Eksen Teoremi / SAT.)
- `getOBBMTV(a, b)` — **Minimum Translation Vector**: en az örtüşen eksen, `{ nx, ny, depth }`.
  Normal **B'den A'ya** bakar (aracı dışarı çıkaran yön).
- `getOBBOverlapDepth(a, b)` — yalnızca derinlik (MTV'nin `depth`'i).

Araç gövdesi tek bir sabit ayak izinden türetilir (`src/content/street/streetConstants.ts`):

| Sabit | Değer | Anlam |
|---|---|---|
| `CAR_2D_LENGTH` / `CAR_2D_WIDTH` | 78 × 38 | Görünen gövde (2D birim) |
| `CAR_2D_COLLISION_LENGTH` / `..._WIDTH` | 74 × 34 | Çarpışma kutusu (her yandan 2 birim içeride) |

### 1.2 Çarpışma sabitleri

`src/content/street/streetConstants.ts`

| Sabit | Değer | Anlam |
|---|---|---|
| `CRASH_CLOSING_SPEED` | **0.62** | Kaza eşiği: temas normali yönündeki **kapanma hızı** (birim/kare). İleri maks 1.55'ün %40'ı; geri maks 0.95'in %65'i. |
| `HARD_PENETRATION_DEPTH` | **4** | Hızdan bağımsız derin çarpma: örtüşme bu derinliği **artırırsa** kaza. |
| `SCRAPE_CRASH_SECONDS` | **1.2** | Aynı nesneyle kesintisiz **hareketli** temas bu süre sürerse kaza. |
| `SCRAPE_MIN_MOVE` | 0.02 | Bu kareden az yer değiştirme "dinlenme" sayılır (sürtünme sayacı sıfırlanır). |
| `DEPENETRATION_CAP` | 0.5 | Temasta kare başına en fazla bu kadar dışarı itilir. |
| `STUCK_TIMEOUT_SECONDS` | 1.5 | Gaz basılı + temas + yer değiştirmeme → tek seferlik kaçış itişi + toast. |
| `COLLISION_GRAZE_DEPTH` | 1.5 | Sığ temas eşiği (sürtme sayılır, kaza değil). |
| `CAR_2D_TOUCH_IMPACT_SPEED` | 1.0 | **Eski** mutlak hız eşiği; artık yalnızca test/uyumluluk için tutuluyor. Çarpma kararı bunu kullanmaz. |

> **Eşik nasıl seçildi?** `src/content/roads/roads.contactSpeed.test.ts` 50 bölümün
> planlayıcı çözüm yollarındaki meşru temasları ölçer: kapanma oranı p50 = 0.003,
> p90 = 0.064, p99 = 0.097, maks = 0.508; derinlik p99 = 0.30, maks = 0.31 birim.
> İleri maks hızda bile p99 kapanma hızı 0.15'tir — 0.62 eşiğinin çok altında.
> Geri maks (0.95) ve ileri maks (1.55) ise eşiğin belirgin üstünde.

### 1.3 Entegrasyon ve çarpışma yanıtı

`src/gameplay/RoadGameplay.ts` → `update(dt, input)`, "integrate" bloğu (~280-383):

1. Direksiyon açısı güncellenir (araç yerinde dönemez; kinematik bisiklet modeli).
2. Adım alt-adımlara bölünür (`substeps` = 1..3) → tünelleme imkânsız.
3. Her alt-adımda konum ilerletilir, `detectCollision()` çağrılır.

Çarpışma bulununca:

| Durum | Davranış | Kod |
|---|---|---|
| `mover` veya `cone` | **Her örtüşme kaza** (klasik kural) | `update()` ~318 |
| Duvar/park, derinlik **büyüyerek** ≥ `COLLISION_GRAZE_DEPTH` | Kaza (derin darbe) | `deepImpact` ~321-322 |
| Duvar/park, derinlik **büyüyerek** ≥ `HARD_PENETRATION_DEPTH` | Kaza (derin darbe, hızdan bağımsız) | `hardImpact` ~322 |
| Duvar/park, **kapanma hızı** ≥ `CRASH_CLOSING_SPEED` | Kaza (`@impact`) | ~343-356 |
| Diğer (sığ/yavaş temas) | **Kayma (slide)**: yalnızca içeri giden hız bileşeni iptal edilir, teğet serbest | ~357-372 |

**Kapanma hızı** (`closingSpeed()`, tanım ~581-598): `-(hareket · MTV normali)`.
Gerçek yer değiştirme vektörü kullanılır (hedeflenen hız değil), böylece duvara
yaslanıp gaz basan araç "0 kapanma" üretir — yaslanma kaza değildir.

Aynı kutuya kısa süre önce değmişse (`touchCooldownByDetail`, 6 kare) `@impact`
bastırılır: dışarı itmenin yarattığı yeniden giriş sahte çarpma sayılmaz.

### 1.4 Yumuşak dışarı itme + yaw vetosu

`update()`, "resting contact" (~385-421):

- Her karede toplam MTV yönünde en fazla `DEPENETRATION_CAP` (0.5) dışarı itilir.
- Dönme derinliği depenetrasyonun kapatabileceğinden fazla artırıyorsa yaw geri alınır
  (dar yerde kuyruk döndürüp çıkabilmek için eşik 0.5).

### 1.5 Sıkışma güvenlik ağı

`update()`, "stuck safety net" (~454-484): gaz basılı + temas + 1.5 sn yer
değiştirmeme → MTV boyunca 1.5 birimlik tek seferlik itiş + `onStuck('Sıkıştın,
ters yöne git')` → `road:stuck` olayı → toast (`src/main.ts`).

---

## 2. Bölümü kaybetme (yanma) koşulları

### 2.1 Neler kaza sayılır?

| Tetikleyici | Nerede |
|---|---|
| Hareketli araca (mover) herhangi bir örtüşme | `RoadGameplay.update()` ~318 |
| Dubaya (cone) herhangi bir örtüşme | aynı yer |
| Duvar/park araca **derin** giriş (≥ graze eşiği kadar büyüme) | ~321-322 |
| Duvar/park araca **çok derin** giriş (≥ 4 birim büyüme) | ~322 |
| Duvar/park araca **hızlı** yaklaşma (kapanma ≥ 0.62) — **ileri ve geri** | ~343-356 |
| Aynı nesneyle **1.2 sn kesintisiz sürtünme** | ~423-452 |
| (JSON haritalar) kendi çarpışma sistemi | `GameEngine` ~1028 |

Ayrıca **zaman aşımı yoktur**: süre dolunca bölüm kaybedilmez (yalnızca yıldız düşer).
Sınır dışına çıkma da ayrı bir kural değildir — dış çerçeve duvarları bunu kapsar.

> **Neden eskiden geri viteste kaza olmuyordu?** Eski kural mutlak hız ≥ 1.0
> istiyordu; geri vitesin maksimumu 0.95'ti. Artık **kapanma hızı** kullanılır
> (0.62 eşiği), bu yüzden geri viteste sert çarpma da kaza sayılır.

### 2.2 Kaza akışı

```
RoadGameplay.handleCollision(kind, detail, info)
  → options.onCollision(kind, detail)                  // src/gameplay/RoadGameplay.ts
  → GameEngine.onCollision()                            // src/core/GameEngine.ts ~768
      → events.emit('vehicle:collision', { tag })       // main.ts: lastCollisionTag
      → events.emit('level:failed', { reason: 'collision' })
      → this.pendingRestart = levelId
  → GameEngine.fixedUpdate()                            // ~1131-1140
      bir sonraki karede: loop.stop(); loadLevel(restartId); loop.start()
  → main.ts 'level:failed' handler                      // ~459-470
      showCrashWarning(label)
```

### 2.3 Mesaj metinleri

`src/main.ts` ~459-470 (Türkçe metinler burada):

| `lastCollisionTag` | Metin |
|---|---|
| `barrier` (duvar/çerçeve/ince bariyer) | `Bariyere çarptın!` |
| `cone` (duba) | `Trafik dubasına çarptın!` |
| `vehicle` (park araç / mover) | `Araçla çarptın!` |
| (etiket yoksa) | `ÇARPTIN!` |

Banner `showCrashWarning()` (~73-84), `CRASH_WARNING_MS = 1200` ms görünür.
Etiket eşlemesi `GameEngine.onCollision()` içinde: `wall → barrier`,
`cone → cone`, diğerleri `vehicle`.

---

## 3. Bölümü kazanma koşulları

### 3.1 Road bölümleri (1-50)

`src/gameplay/RoadGameplay.ts` → `updateObjective(dt)` (~764-799):

- Konum: `mesafe < target.tolD`
- Açı: `açıFarkı < target.tolA` (0..π/2 aralığına indirgenir)
- Hız: `|speed| < 0.12` (durma şartı — P vitesi şart değil, durmak yeterli)
- **1.4 sn** bu durumda kalma (`REQUIRED_PARK_TIME`, ~93)
- İçeriden çıkınca sayaç 2× hızla azalır.

Tamamlanınca `onComplete({ timeMs, collisions, stars })` çağrılır
(`starsFor`, ~801-806):

| Süre | Yıldız |
|---|---|
| ≤ `parTime` | 3 |
| ≤ `parTime × 1.45` | 2 |
| üstü | 1 |

`tolD` / `tolA` / `parTime` her bölümün `target` verisinde
(`src/content/street/levelsData.ts`); bölüm 36 gibi özel durumlar
`LEVELS[35]` override'ı ile genişletilmiştir.

### 3.2 JSON harita bölümleri

`src/gameplay/ParkingObjective.ts` → `update()`:
`posTolerance`, `angleToleranceDeg`, `requiredSecondsInside` (varsayılan 2 sn,
`GameEngine` ~959-962) ve `drainRate`. Yıldızlar
`src/gameplay/ScoringSystem.ts` → `finalize(timeMs)`.

---

## 4. Bölüm verisi

- **Tanımlar:** `src/content/street/levelsData.ts` — `LEVELS` dizisi (50 bölüm).
  Yardımcılar: `frame()` (dış çerçeve), `pcar()` (park araç), `perpSlot()` /
  `parSlot()` (hedef + iki komşu), `carRow()`, `xr()` (x aralığı), `mover()`, `cone()`.
- **Zorluk basamakları:** aynı dosyada `TIERS` (~647) — bölüm aralıklarına göre
  duvar/park sayısı ve hedef toleranslarını üretir.
- **Çalışma zamanı adaptörü:** `src/content/roads/levels.ts` → `roadLevelAt(index)`
  derin kopya döndürür (`RoadLevel` tipi). Oyun asla kaynak diziyi değiştirmez.
- **Bölüm kimliği:** `level_001` … `level_050` (`roadLevelFromId`).

**Yeni bölüm eklemek:** `levelsData.ts` içindeki `LEVELS` dizisine yeni bir nesne
ekleyin (`name`, `parTime`, `start`, `target`, `walls`, `parkedCars`, `cones`,
`movers`). `roads.plan.test.ts` yeni bölümün çözülebilir olduğunu,
`roads.test.ts` hedef toleranslarının yeterli olduğunu doğrular.

---

## 5. Girdi ve fizik sabitleri

### 5.1 Fizik (`RoadGameplay.ts` → `PHYS`, ~88-96)

| Sabit | Değer |
|---|---|
| `maxSpeed` | 1.55 (ileri maks, birim/kare) |
| `maxReverseSpeed` | −0.95 (geri maks) |
| `accel` | 0.045 |
| `brakeForce` | 0.11 |
| `friction` | 0.022 |
| `maxSteer` | 0.62 rad |
| `wheelBase` | 52 |

`GRACE_STEPS = 30`: (yeniden) doğuştan sonraki ilk 30 karede temas yok sayılır.

### 5.2 Vites kuralları

`src/input/gearRules.ts`:

- `GEAR_SWAP_SPEED_LIMIT = 1.5` — D↔R geçişi için araç (neredeyse) durmalı.
- `requestGear(gear, speedProvider)` — hız limitinin üstünde reddeder + toast.
- N ve P her zaman seçilebilir; P aracı fizikte durdurur.

### 5.3 Kontroller

- Klavye: `KeyboardInputAdapter` (`w` gaz, boşluk fren, oklar direksiyon, `r` vites).
- Dokunmatik: `TouchInputAdapter` (korna direksiyon ortasında; sağda Vitesler → Fren → Gaz).

---

## 6. Hata ayıklama

| Araç | Ne yapar |
|---|---|
| `?debug=1` (veya `debugRoad=1`) | İlk temasta **dondurur** ve tanı kaydeder (`debugFreeze`), kutuları çizer. |
| `?debug=colliders` | Gerçek oyun kuralları çalışır; yalnızca çarpışma kutuları görünür. |
| `window.__roadDebug` | `build` (her yeniden başlatmada artar), `session` (canlı `RoadGameplay`), `level`, `freeze`, `camera`, `cameraMode`. |
| `window.__parkEngine` | Motor (kamera çevirme, sahne, `isRunning`). |
| `console.info('[road] …')` | Her temas (`touch … depth=…`), her kaza (`collision … @impact/@scrape`) ve sıkışma ağı loglanır. |
| `?sai=r62,t0,b21,l62` | Sahte güvenli alan (çentik) ölçüsü — HUD testleri için. |

Doğrulama betikleri (`tools/`): `collapse` testleri için `lamp-symmetry.cjs`,
`crash-reverse.cjs`, `verify-road.cjs`; tarayıcı testleri `npm run dev` ile çalışır.

---

## 7. Dağınık / tekrarlanan kurallar (bilgi — refaktör yapılmadı)

Aşağıdakiler aynı kavramın birden fazla yerde tekrarlandığı yerlerdir:

1. **İki ayrı "park hedefi" uygulaması.** Road bölümleri (1-50) `RoadGameplay.updateObjective()`
   içinde; JSON haritaları `ParkingObjective` sınıfında. İkisi de "konum + açı + bekleme"
   kuralını ayrı ayrı uygular (farklı sabit adları: `tolD/tolA/REQUIRED_PARK_TIME` vs
   `posTolerance/angleToleranceDeg/requiredSecondsInside`).
2. **İki ayrı yıldız hesabı.** `RoadGameplay.starsFor()` (parTime tabanlı) ve
   `ScoringSystem.finalize()` (JSON haritalar). Road yıldızı çarpışma sayısını
   kullanmaz; JSON haritalar kullanabilir.
3. **İki ayrı çarpışma yolu.** Road: `RoadGameplay.update()` (SAT/MTV, kayma).
   JSON haritalar: `CollisionSystem` + `GameEngine` (~1028). Road tarafındaki
   eşikler (`CRASH_CLOSING_SPEED` vb.) JSON tarafında geçerli değildir.
4. **`CAR_2D_TOUCH_IMPACT_SPEED` artık ölü kural.** Sabit duruyor ve testlerde
   referans veriliyor, ancak çarpma kararı `CRASH_CLOSING_SPEED` kullanır.
5. **Kaza etiketi eşlemesi iki yerde.** `GameEngine.onCollision()` etiketi üretir
   (`wall→barrier`), `main.ts` etiketi metne çevirir. Yeni bir nesne türü eklenirse
   iki yer de güncellenmelidir.
6. **Bölüm tolerans override'ı.** `levelsData.ts` içinde bölüm 36 gibi özel
   bölümler `LEVELS[35]` üzerinden genişletilir; genel kural tabloda değil,
   tek tek bölüm verisinde yaşar.
