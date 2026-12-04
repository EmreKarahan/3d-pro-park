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
| **TEK çarpışma kuralı** | `src/gameplay/collisionRules.ts` | `CONTACT_EPSILON`, `isContactDepth()`, `collisionTag()`, `crashMessageKeyForTag()`, `substepCount()`, `vehicleBodyShape()` |
| Çarpışma şekli (OBB) ve SAT derinliği | `src/content/roads/geometry2d.ts` | `getCorners`, `checkOBBCollision`, `getOBBMTV`, `getOBBOverlapDepth`, `circleOBBPenetration` |
| Görünür gövde = çarpışma şekli | `src/gameplay/collisionRules.ts` | `VEHICLE_BODY_SHAPES`, `vehicleBodyShape(model)` (pahlı OBB, GLB'den ölçülü) |
| Fizik sabitleri (hız, direksiyon, fren) | `src/gameplay/RoadGameplay.ts` | `PHYS`, `REQUIRED_PARK_TIME` |
| Entegrasyon + alt-adımlar + temas testi | `src/gameplay/RoadGameplay.ts` | `update()` → "integrate" bloğu, `detectCollision()` |
| Kaza işleyişi (tek sefer) | `src/gameplay/RoadGameplay.ts` | `handleCollision()` |
| Park hedefi (kazanma) | `src/gameplay/RoadGameplay.ts` | `updateObjective()` |
| Yıldız hesabı (road) | `src/gameplay/RoadGameplay.ts` | `starsFor()` |
| Park hedefi (JSON haritalar) | `src/gameplay/ParkingObjective.ts` | `ParkingObjective.update()` |
| Yıldız hesabı (JSON haritalar) | `src/gameplay/ScoringSystem.ts` | `ScoringSystem.finalize()` |
| Kaza → olay → yeniden başlatma | `src/core/GameEngine.ts` | `onCollision` (~778-790), `pendingRestart`, `fixedUpdate()` (~1131-1140) |
| Kaza mesajları + banner | `src/main.ts` | `showCrashWarning()` (~73-84), `level:failed` handler (~459-470) |
| Bölüm verisi | `src/content/street/levelsData.ts` | `LEVELS`, `TIERS`, `frame`, `pcar`, `perpSlot`, `carRow` |
| Bölüm adaptörü (kopya + yardımcılar) | `src/content/roads/levels.ts` | `roadLevelAt`, `RoadLevel` |
| Vites kuralları (D↔R için durma şartı) | `src/input/gearRules.ts` | `GEAR_SWAP_SPEED_LIMIT`, `requestGear()` |
| Direksiyon (1.5 tur, dokunmatik dondurme) | `src/input/steeringModel.ts`, `src/input/TouchInputAdapter.ts` | `WHEEL_HALF_LOCK_DEG`, `rotateWheelBy()`, `decayWheelDeg()` |
| Hata ayıklama | `src/core/GameEngine.ts`, `src/gameplay/RoadGameplay.ts` | `?debug=1`, `?debug=colliders`, `__roadDebug`, `console.info('[road] …')` |

---

## 1. Çarpışma kuralları

### 1.1 Çarpışma tespiti (SAT / OBB)

`src/content/roads/geometry2d.ts`

- `getCorners(cx, cy, w, h, angle)` — bir kutunun 4 köşesi (2D, y aşağı).
- `getChamferedCorners(cx, cy, w, h, angle, chamfer)` — köşeleri 45° kırpmış
  dikdörtgen (8 köşe): **araç gövdelerinin çarpışma şekli**.
- `checkOBBCollision(a, b)` — iki konveks çokgen kesişiyor mu? (SAT; çokgen de olur.)
- `getOBBMTV(a, b)` — **Minimum Translation Vector**: en az örtüşen eksen, `{ nx, ny, depth }`.
  Normal **B'den A'ya** bakar (aracı dışarı çıkaran yön).
- `getOBBOverlapDepth(a, b)` — yalnızca derinlik (MTV'nin `depth`'i).
- `circlePolygonPenetration(circle, corners)` — daire–çokgen örtüşme derinliği (duba testi).

Araç mesh'i tek bir sabit ayak izine normalize edilir (`src/content/street/streetConstants.ts`):

| Sabit | Değer | Anlam |
|---|---|---|
| `CAR_2D_LENGTH` / `CAR_2D_WIDTH` | 78 × 38 | Mesh sınırlayıcı kutusu (ayna uçları dahil), model normalizasyonu |

**Ama çarpışma kutusu bu 78×38 dikdörtgen DEĞİLDİR.** O dikdörtgen, arabanın
yuvarlak gövdesinin dışında boş köşeler içeren bir `bbox`'tır: iki araç
köşe-köşeye yaklaştığında kutular örtüşürken görünür gövdeler arasında hâlâ
2.9–4.2 birim boşluk kalırdı ("değmediği halde Araçla çarptın!" hatası).
Bunun yerine her modelin **görünür gövde siluetinden ölçülmüş** pahlı bir OBB
kullanılır (`src/gameplay/collisionRules.ts` → `VEHICLE_BODY_SHAPES`):

| Model | Gövde (ölçülen) | Çarpışma şekli (uzunluk × genişlik + pah) |
|---|---|---|
| compact | 78 × 38 | 77 × 31 + c1 |
| pickup | 78 × 38 | 77 × 31 + c1 |
| sport | 77.8 × 37.6 | 76 × 31 + c6.5 |
| suv2 | 75 × 38 (pivot +1.5 kayık) | 70 × 31 + c2.5 |
| suv4 | 78 × 38 | 77 × 31 + c3 |
| truck | 77.9 × 37.6 | 77 × 29 + c2.5 |
| (bilinmeyen/test) | — | 70 × 30 + c3 (varsayılan) |

- Genişlik 31 (±15.5): yan aynalar hariç düz gövde yanları (aynalar 38'e tek
  noktada ulaşır). Tüm modellerde ±15–16'da düz yan var.
- Uzunluk ~77 (±38.5): tampon mesafesi korunur → bariyer temasları doğru.
- Pah (chamfer) yuvarlak köşeleri keser → köşe-köşe hayalet temas imkânsız.
- Bu şekiller GLB'lerden ölçülür ve `vehicleBodyShape.test.ts` her model için
  **çarpışma şekli ⊆ görünür gövde silueti** sözleşmesini doğrular: kaza varsa
  görünür gövdeler mutlaka değiyor. Pivot/ölçek kayması da aynı testle
  doğrulanır (gövde merkezi pivot'tan ≤ 1.5 birim).
- Oyuncu aracının şekli seçilen modele göre (`RoadGameplayOptions.playerModel`),
  trafik araçlarınınki motorun atadığı `parked.model` / `mover.model`'a göre
  seçilir — çizilen mesh ile çarpışma şekli aynı modelden gelir.

### 1.2 Çarpışma kuralı (sıfır tolerans)

`src/gameplay/collisionRules.ts` — kuralın **tek** kaynağı:

| Sabit / fonksiyon | Değer / anlam |
|---|---|
| `CONTACT_EPSILON` | **0.05** — yalnızca kayan nokta gürültüsü tabanı. Gerçek/görünür bir teması asla "değmedi" saymaz. |
| `isContactDepth(depth)` | `depth > CONTACT_EPSILON` → temas. |
| `GRACE_STEPS` | 30 — (yeniden) doğuştan sonraki ilk 30 karede temas yok sayılır. |
| `MAX_SUBSTEP_DISTANCE` | 0.5 birim — alt-adım başına en fazla yer değiştirme. |
| `MAX_SUBSTEP_ROTATION` | π/180 (~1°) — alt-adım başına en fazla dönüş. |
| `MAX_SUBSTEPS` | 64 — güvenlik üst sınırı. |
| `substepCount(distance, angleDelta)` | İki sınırdan büyüğü; kare hızından bağımsız 60 Hz sabit adım. |
| `collisionTag(kind)` | `wall→barrier`, `cone→cone`, diğerleri `vehicle`. |
| `crashMessageKeyForTag(tag)` | tek i18n anahtar eşlemesi (`crash.wall/cone/vehicle/generic`). |
| `VEHICLE_BODY_SHAPES` / `vehicleBodyShape(model)` | model başına ölçülmüş pahlı gövde şekli (bkz. 1.1). |

**Kural:** gövde çokgeni (veya duvar kutusu / duba dairesi) örtüşme derinliği
`CONTACT_EPSILON`'dan büyükse — nesne türü, vites (D/R/N/P) ve hız ne olursa
olsun — **kaza**. Hız, kapanma hızı, derinlik eşiği, sürtünme süresi veya temas
soğuması yoktur. Tolerans kalibrasyonu hızla değil **şekille** yapılır: çarpışma
şekli görünür gövdenin içindedir, bu yüzden ince manevrada haksız "çarptın"
çıkmaz, gerçek gövde teması ise her zaman kazadır.

### 1.3 Entegrasyon, alt-adımlar ve tünelleme

`src/gameplay/RoadGameplay.ts` → `update(dt, input)`, "integrate" bloğu:

1. Direksiyon açısı güncellenir (araç yerinde dönemez; kinematik bisiklet modeli).
2. Adım, `substepCount(speed, angularVelocity)` ile alt-adımlara bölünür:
   alt-adım başına ≤ 0.5 birim ve ≤ ~1° → kamyon köşesi bile duvarı atlayamaz.
3. Her alt-adımda konum/açı ilerletilir ve `detectCollision()` çağrılır.

`detectCollision()` **tüm** nesne türlerini aynı yoldan test eder:

| Nesne | Test |
|---|---|
| Duvar / çit / bariyer | pahlı oyuncu çokgeni vs duvar kutusu (SAT) |
| Park halindeki araç | pahlı gövde vs pahlı gövde (SAT), şekil = aracın modeli |
| Hareketli araç | pahlı gövde vs pahlı gövde (SAT), şekil = aracın modeli |
| Duba | `circlePolygonPenetration` (daire–pahlı gövde) |

Temas varsa `handleCollision(hit)` çağrılır ve döngü kırılır. Kayma,
depenetrasyon, "temas pozunda durdur" veya sıkışma güvenlik ağı **yoktur**.

### 1.4 Kaldırılan eski kurallar

Aşağıdakiler bu sürümde **kaldırıldı** (kodsuz, sabitsiz):

| Kaldırılan | Eskiden ne yapıyordu |
|---|---|
| `CRASH_CLOSING_SPEED` | Kapanma hızı eşiği (0.62); yavaş temas kaza değildi |
| `HARD_PENETRATION_DEPTH` | 4 birim derin örtüşme eşiği |
| `SCRAPE_CRASH_SECONDS` / `SCRAPE_MIN_MOVE` | 1.2 sn kesintisiz sürtünme kuralı |
| `COLLISION_GRAZE_DEPTH` | 1.5 birim "sürtme" eşiği |
| `DEPENETRATION_CAP` | Kare başına 0.5 birim dışarı itme |
| `STUCK_TIMEOUT_SECONDS` / `road:stuck` | Sıkışma güvenlik ağı + toast |
| `touchCooldownByDetail` | Temas sonrası 6 karelik çarpma bastırma |
| `CAR_2D_TOUCH_IMPACT_SPEED` | Ölü mutlak hız eşiği |
| Kayma (slide) / yaw vetosu | Duvara yaslanıp kayma |

---

## 2. Bölümü kaybetme (yanma) koşulları

### 2.1 Neler kaza sayılır?

| Tetikleyici | Nerede |
|---|---|
| Duvar/çit/bariyer ile **herhangi bir görünür temas** | `RoadGameplay.detectCollision()` → `handleCollision()` |
| Park halindeki araçla herhangi bir görünür temas | aynı yer |
| Hareketli araçla herhangi bir görünür temas | aynı yer |
| Duba ile herhangi bir görünür temas | aynı yer |
| (JSON haritalar) kendi çarpışma sistemi | `GameEngine` |

Vites, hız, açı ve araç modeli sonucu değiştirmez. Ayrıca **zaman aşımı yoktur**:
süre dolunca bölüm kaybedilmez (yalnızca yıldız düşer). Sınır dışına çıkma da
ayrı bir kural değildir — dış çerçeve duvarları bunu kapsar.

### 2.2 Kaza akışı (mesaj → yeniden başlatma)

```
RoadGameplay.handleCollision(hit)
  → options.onCollision(kind, detail)                    // src/gameplay/RoadGameplay.ts
  → GameEngine onCollision                               // src/core/GameEngine.ts
      → events.emit('vehicle:collision', { tag })         // tag = collisionTag(kind)
      → events.emit('level:failed', { reason: 'collision' })
      → pendingRestart = levelId
      → pendingRestartAt = simSeconds + CRASH_RESTART_DELAY_SECONDS
  → main.ts 'level:failed' handler                        // src/main.ts
      showCrashWarning(t(crashMessageKeyForTag(tag)))
  → GameEngine.fixedUpdate() (her sabit adımda simSeconds artar)
      simSeconds >= pendingRestartAt olunca:
        loop.stop(); loadLevel(restartId); loop.start()
  → 'level:loaded' handler: hideCrashWarning() (metin de temizlenir)
```

- Kaza **tek sefer** işlenir (`failed` bayrağı + `pendingRestart` guard'ı);
  bir kazada tek yeniden başlatma olur.
- Yeniden başlatma: araç başlangıç konumu/açısı, hız/direksiyon/vites sıfır,
  süre sıfır (`elapsedSeconds`), hareketli araçlar başlangıç konumu, çarpışma
  durumu temiz.
- Mesaj en fazla ~0.9 sn görünür (`CRASH_WARNING_MS = 900`); yeniden başlatma
  gecikmesi `CRASH_RESTART_DELAY_SECONDS = 0.6` sn'dir. Yeni bölümde banner
  gizlenir **ve** metni silinir; eski "ÇARPTIN" ekranda kalmaz.
- Başlangıç koruması: `GRACE_STEPS = 30` kare. Spawn pozunda çakışma olmadığı
  `colliderAudit.test.ts` ile 50 bölüm için doğrulanır.

### 2.3 Mesaj metinleri

Metinler i18n sözlüklerinde (`src/i18n/locales/*.ts` → `crash.*`); eşleme
tek yerde: `collisionRules.crashMessageKeyForTag()`.

| `lastCollisionTag` | Anahtar | Türkçe |
|---|---|---|
| `barrier` (duvar/çerçeve/ince bariyer) | `crash.wall` | `Bariyere çarptın!` |
| `cone` (duba) | `crash.cone` | `Trafik dubasına çarptın!` |
| `vehicle` (park araç / mover) | `crash.vehicle` | `Araçla çarptın!` |
| (etiket yoksa) | `crash.generic` | `ÇARPTIN!` |

---

## 3. Bölümü kazanma koşulları

### 3.1 Road bölümleri (1-50)

`src/gameplay/RoadGameplay.ts` → `updateObjective(dt)`:

- Konum: `mesafe < target.tolD`
- Açı: `açıFarkı < target.tolA` (0..π/2 aralığına indirgenir)
- Hız: `|speed| < 0.12` (durma şartı — P vitesi şart değil, durmak yeterli)
- **1.4 sn** bu durumda kalma (`REQUIRED_PARK_TIME`)
- İçeriden çıkınca sayaç 2× hızla azalır.

Tamamlanınca `onComplete({ timeMs, collisions, stars })` çağrılır
(`starsFor`):

| Süre | Yıldız |
|---|---|
| ≤ `parTime` | 3 |
| ≤ `parTime × 1.45` | 2 |
| üstü | 1 |

`tolD` / `tolA` / `parTime` her bölümün `target` verisinde
(`src/content/street/levelsData.ts`). Görünür gövde kutusu (78×38) sonrası
ölçülen açıklığa göre daraltılan bölümler (eski → yeni `tolD`):
L14 13→10, L18 12→11, L20 12→10, L23 11→9, L26 10→9, L29 10→8,
L30 10→8, L39 9→8, L49 8→7, L50 8→7. Bölüm 36 kolaylaştırması
(`tolD=14`, `tolA=0.13`) ve Bölüm 37 geri park korundu.

Paralel park komşuları (`c` = iki araç arası boşluk) yeni kutuyla çözülebilir
hale getirildi: L26 komşuları `parSlot(c=24)` yapıldı (eski 613/787), L28 c 26→40,
L33 c 26→40, L37 c 20→26, L39 c 24→44 (+ hedef y 428→433),
L40 c 22→32, L44 c 22→36, L45 c 24→30. Zorluk sırası (TIERS 1→50) korunur.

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
| `?debug=1` (veya `debugRoad=1`) | İlk temasta **dondurur** ve tanı kaydeder (`debugFreeze`); tüm çarpışma şekilleri (araçlarda gerçek pahlı gövde) + çakışan iki şekil (oyuncu mavi, vurulan sarı) çizilir. |
| `?debug=colliders` | Gerçek oyun kuralları çalışır; yalnızca çarpışma şekilleri görünür (oyuncu şekli her adımda aracı izler). |
| `window.__roadDebug` | `build` (her yeniden başlatmada artar), `session` (canlı `RoadGameplay`), `level`, `freeze`, `camera`, `cameraMode`. |
| `window.__parkEngine` | Motor (kamera çevirme, sahne, `isRunning`, `start/stop`). |
| `console.info('[road] …')` | Her kaza `collision <kind> <detail> car=(…, depth=…)` olarak loglanır. |
| `?sai=r62,t0,b21,l62` | Sahte güvenli alan (çentik) ölçüsü — HUD testleri için. |

Doğrulama betikleri (`tools/`): `crash-zero-tolerance.cjs` (duvar/park/mover/
duba + **L37 hayalet pozu çarpmıyor / gerçek gövde teması çarpıyor**, yavaş
temas → mesaj → yeniden başlatme, ekran görüntüleri), `crash-reverse.cjs`,
`verify-road.cjs`; tarayıcı testleri `npm run dev` ile.

**Araç-araç hayalet teması nasıl doğrulanır:**

1. `npx vitest run src/gameplay/vehicleBodyShape.test.ts` — her GLB'nin
   görünür gövde siluetini yeniden ölçer; çarpışma şeklinin siluetin İÇİNDE
   olduğunu, pivot kayması olmadığını ve tampon mesafesinin korunduğunu
   doğrular (yeni model eklerken de bu testi çalıştırın).
2. `npx vitest run src/gameplay/collisionMatrix.test.ts` — 5 nesne × 2 vites ×
   4 hız (0.02 creep dahil) × 3 açı: her gerçek temas kaza, 0.5 birim
   açıklıklı yakın geçiş kaza değil.
3. `npx vitest run src/gameplay/RoadGameplay.test.ts` — L37 hayalet pozu
   (köşe öpücüğü, görünür boşluk) çarpmaz; aynı yerde gerçek gövde çakışması
   çarpar.
4. `npm run dev` + `node tools/crash-zero-tolerance.cjs` — gerçek tarayıcıda
   aynı senaryolar + ekran görüntüleri (`tools/shots/zero-tolerance/`).
5. `?debug=colliders` ile oyun içinde çarpışma şekillerini görünür yapın:
   araçlarda pahlı gövde (aynalar hariç), duvarlarda kutu, dubalarda daire.

---

## 7. Dağınık / tekrarlanan kurallar (çarpışma tarafı tek yola bağlandı)

1. **Çarpışma kuralı artık tek yerde.** `src/gameplay/collisionRules.ts` sabitleri
   (epsilon, alt-adım, doğuş koruması, etiket/mesaj eşlemesi) ve
   `RoadGameplay.detectCollision()` tek yol. Eski ikinci yol (kapanma hızı /
   derinlik / sürtünme / kayma) **kaldırıldı**; ölü sabitler silindi.
2. **Road planlayıcısı tek kopya.** `src/content/roads/planner.ts` hem
   `roads.plan.test.ts` hem `ghostCollision.test.ts` tarafından kullanılır;
   eskiden test dosyalarında kopyalanan SAT/planlayıcı kodu kaldırıldı.
3. **Kaza etiketi/mesaj eşlemesi tek yerde.** `collisionTag()` ve
   `crashMessageKeyForTag()`; `GameEngine` yalnızca `collisionTag()` çağırır,
   `main.ts` yalnızca `crashMessageKeyForTag()`.
4. **Hâlâ ayrı (çarpışma dışı, kapsam dışı):** Road `updateObjective()` vs JSON
   `ParkingObjective` park hedefi; `RoadGameplay.starsFor()` vs
   `ScoringSystem.finalize()` yıldız hesabı. Bunlar bu görevin kapsamı değildir.
5. **JSON haritalar** hâlâ `CollisionSystem` + `GameEngine` yolunu kullanır;
   yeni `CONTACT_EPSILON` kuralı Road bölümleri (1-50) içindir.
