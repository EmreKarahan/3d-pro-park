# Yol / harita sistemi (road & map system)

Bu sistem, `assetsofgame/harita_paketi` içindeki **çalışan referans** kodun
(`road_scenery.js`, `levels_data.js`, `tools/*.js`) birebir portudur. Kendi
basitleştirilmiş kutu haritası **değildir**.

## Tek doğruluk kaynağı: 2B veri

Dünya 1200 x 650 birim, ekran `y` aşağı. 3B ölçek `0.1`:

```
to3DX(x) = (x - 600) * 0.1
to3DZ(y) = (y - 325) * 0.1
rotation.y = -angle      (2B açı ile 3B yaw ters işaretli)
```

Araba gövdesi 78x38, çarpışma gövdesi 74x34 (her yönde 2 birim pay).

Bölüm = veri: `start`, `target`, `walls[]` (sol-üst köşe + boyut),
`parkedCars[]` (merkez), `cones[]`, `movers[]`, `decor{paint[], props[]}`.

**Aynı diziler hem 3B mesh'i hem 2B çarpışmayı üretir.** Bina, kaldırım,
tabela, ağaç, lamba, çit gibi dekorlar çarpışma listesine **girmez**.

## Dosyalar

| Dosya | Rol |
| --- | --- |
| `src/content/street/levelsData.ts` | 50 bölüm + `D(n, boya, nesneler)` dekoru — referanstan **birebir**, değiştirilmez |
| `src/content/street/streetConstants.ts` | 2B sabitler, `SCALE_3D = 0.1`, `to3DX/to3DZ` |
| `src/content/street/streetLevel.ts` | 2B verinin TypeScript tipleri |
| `src/content/roads/levels.ts` | Tip güvenli adaptör: `roadLevelFromId`, derin kopya, seviye adları |
| `src/content/roads/geometry2d.ts` | `getCorners` (merkez bekler), SAT OBB testi, daire-OBB testi |
| `src/rendering/streetScene.ts` | Asfalt canvas dokusu, kaldırım/bina/park/çit, tabela, ışık, kasis (referans `road_scenery.js`) |
| `src/rendering/RoadCarFactory.ts` | `assetsofgame/Assets/GlbModels` araçları (6 model); +X ön, pivot ortalanmış, palet boyası yeniden renklendirilir |
| `src/rendering/RoadEnvironment.ts` | Gündüz sahnesi: `#c1defe` gökyüzü, sis 0.0032, hemi 0.62 + dir 0.6, çim |
| `src/rendering/RoadCameraRig.ts` | 4 kamera: takip, kuş bakışı genel, kuş bakışı araç yönlü, izometrik |
| `src/gameplay/RoadGameplay.ts` | 2B fizik + OBB çarpışma + park hedefi (referans `update()`) |
| `src/core/GameEngine.ts` | `level_001..050` → road pipeline, diğer idler → JSON harita |

## Çarpışma ("değmiyorum ama çarptın" hatası)

- Dikdörtgenlerde **merkez/köşe karışmaz**: `walls` sol-üst köşedir,
  `getCorners`'a `x + w/2, y + h/2` verilir.
- `parkedCars` / `movers` merkez + açı (`w-2`, `h-2` gövde).
- Çarpışma sadece 2B dikdörtgen/daire ile; 3B bounding box veya raycast yok.
- Bölüm yüklenince ilk **30 kare** çarpışma kontrol edilmez; `speed`,
  `angle`, `steerAngle` sıfırlanır. Her yükleme `walls/parkedCars/cones/movers`
  dizilerini yeniden atar (push ile birikmez).
- Hız yüksekse hareket 2-3 alt adıma bölünür (tünelleme yok).
- Çarpışmada konsola `type + index + rect` yazılır, örn.
  `[road] collision wall wall#4 rect(450,125,30,210) car=(x=413.3, y=220.0, angle=0.00, collider=74x34)`.
- `?debug=1` (veya `?debug=colliders`, `?debugRoad=1`) ile duvar, park aracı,
  hareketli araç ve duba çarpışma kutuları yarı saydam kırmızı çizilir — hayalet
  kutu anında görünür. Kutular fizikle AYNI 2B dizilerden üretilir.
- Trafik araçlarının çarpışma kutusu modelden bağımsız sabit 74x34'tür (kamyon
  seçilse bile bölüm çözülebilir kalır).

## Doğrulama

```bash
npm test            # val + idle + plan (referans tools/ portları)
npm run dev         # 1. terminal
npm run verify:road # 2. terminal: 50 bölüm yükleme + idle + ekran görüntüleri
```

Testler (`src/content/roads/`):

- `roads.test.ts` — referans `val.js`: başlangıç/hedef hiçbir şeyle çakışmaz,
  hedefte `latSlack/lonSlack >= tolD`; `idle.js`: hareketli araçlar duran
  oyuncuya 15 sn içinde çarpmaz.
- `roads.plan.test.ts` — referans `plan.js`: (x, y, açı) durum uzayında
  ileri/geri + 5 direksiyon kilidi ile her bölüm hedefe ulaşılabilir.

`verify:road` gerçek tarayıcıda çalışır (sistem Chrome/Edge,
`playwright-core`). `SHOTS=1` ile `tools/shots/level_0NN.png` kuş bakışı
görüntüleri üretir; `assets/ornek_haritalar/` ile karşılaştırın.

## Oyun içi

- `C` tuşu veya sağ üstteki **Kamera** düğmesi 4 mod arasında geçer.
- Boş alanda sürükleyerek takip/izometrik kamerayı döndürün.
- HUD: süre + park ilerleme çubuğu; hedefte 1.4 sn durunca bölüm biter.
- Çarpışma türü bannera yazılır (bariyer / duba / araç) ve bölüm yeniden başlar.
- **Fren lambaları:** yalnızca oyuncu aracında. Fren pedalı, P'de dururken veya
  yavaşlarken iki kırmızı stop lambası + hafif parlaklık overlay'i yanar; R'de
  beyaz geri vites lambaları yanar. Konum her modelin kendi bounding box'ından
  hesaplanır (arka yüz -X, yükseklik ~%60, yanlar ±%32). Geometri/materyal tüm
  araçlarda paylaşılır ve bölüm kapanınca dispose edilir.
- **Vites:** tek kaynak `src/input/gearStore.ts`. D↔R yalnızca dururken geçer
  (hareketliyken "Önce dur" toast'ı), P/N her hızda seçilebilir, P aracı frenler.
  Dokunmatik butonlar `pointerdown` + `setPointerCapture` ile çalışır (ikinci
  parmakla bile), 44x44 px'den küçük değildir. Klavye: `1..4`, `P`, `N`, `R`.
- **Garaj:** 6 araç da baştan açık; araç + renk seçimi `localStorage`'a yazılır
  (`selected-vehicle`, `vehicle-color`) ve bir sonraki bölümde uygulanır.
  Çarpışma gövdesi tüm araçlarda aynı 74x34.
- **Menü:** X / Esc kapatır, sekmeler içerik değiştirir, bölüm listesi kaydırılır
  (`100dvh` yüksekliğinde `overflow-y:auto` + `touch-action:pan-y`).
- **Tekerlekler:** ön tekerlekler direksiyonla **dikey (Y) eksende** döner
  (`steerPivot.rotation.y = -steerAngle * 1.1`, lerp 0.3), dört tekerlek kendi
  **dingili (yerel X)** etrafında yuvarlanır (`rollPivot.rotation.x =
  distance / radius`). Eksenler ölçülerek doğrulandı: gövde +X ileri ise tekerlek
  mesh'inin yerel X'i dingildir; Z etrafında döndürmek tekerleği yana yatırır
  (camber) — eski hata buydu. Pivotlar tekerleğin kendi merkezindedir (dönüş
  sırasında tekerlek merkezi kaymaz), arka aks hiç yaw almaz. Lastik dingil
  boyunca %4 daraltılır ki tam kırıkken çamurluğa girmesin. Geometri klonlanmaz,
  `attach()` ile taşınır.
- **Garaj:** `src/garage/` modülü — tek 3B önizleme sahnesi (`GaragePreview`),
  ok/sürükleme/kaydırma ile araç geçişi, anlık renk değişimi, SEÇ ile kalıcı
  seçim. Renderer yalnızca garaj açıkken çalışır, kapanınca dispose edilir.
  Yeni araç eklemek: `docs/adding-a-vehicle.md`.
- **Ses:** tamamen sentezlenmiş (`src/audio/AudioSystem.ts`, ses dosyası yok →
  `docs/audio-licenses.md`). Korna basılı tuttukça çalar (kısa dokunuşta en az
  120 ms), hız > %30 fren yapınca gıcırtı, çarpmada tok bir darbe. Ayarlar'da
  Ses Açık/Kapalı + ses seviyesi kaydırıcısı (`localStorage`). Menü açılınca ve
  sekme gizlenince ses susar; ilk dokunuşta `resume()` (mobil politikası).

## Araç modelleri

Altı yazar modeli (`FREE_CAR_01`, `SPORT_CAR_01`, `SUV_4DOOR_01`, `SUV_CAR_01`,
`FREE_PICKUP_TARP_01`, `FREE_TRUCK_01`) `public/assets/models` altında birebir
kopyadır ve `RoadCarFactory` bunları yükler:

- Oyuncu arabası garajdaki seçime göre modellenir
  (`content/cars/*.json` → `model` → GLB).
- Trafik/park araçları her modele dağıtılır (kompakt/SUV ağırlıklı, az sayıda
  pickup ve kamyon).
- Boya, modelin kendi `BASIC COLOR` paletinden UV ile ölçülen gövde
  swatch'ları yeniden renklendirilerek yapılır; cam, lastik, far ve yazılar
  authored kalır.
- Model, kendi ön aksı +X'e bakacak şekilde döndürülür ve 2B gövdeye
  (78x38 → 7.8x3.8) normalize edilir; yükseklik orantılı kalır.

## Kontroller (dokunmatik)

- Sol altta direksiyon; **korna direksiyonun ortasında** (dönen göbek içinde,
  basınca direksiyon sürüklemesi başlatmaz).
- Sağ altta soldan sağa: **vitesler (D/R/N/P)**, **FREN**, **GAZ**.
- Mobilde (`max-width: 520px`) tüm kontroller küçülür ve ekran kenarına
  yapışmaz; HUD sağ üstteki kamera düğmesiyle çakışmaz.
