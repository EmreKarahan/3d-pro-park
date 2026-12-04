# Direksiyon (steering) modeli

Oyuncunun hissettiği direksiyon üç katmandan oluşur:

| Katman | Dosya | Görev |
| --- | --- | --- |
| Dokunmatik kontrol | `src/input/TouchInputAdapter.ts` | Parmağın jant üzerindeki dönüşünü direksiyon açısına çevirir, bırakınca merkezler |
| Geometri + his (saf fonksiyonlar) | `src/input/steeringModel.ts` | 1.5 tur kilidi, oranlar, detent, yay geri dönüşü |
| Görsel tekerlekler | `src/rendering/RoadCarFactory.ts` | Ön tekerlekleri aynı açıyla döndürür |

## 1.5 tur, orantılı

- Direksiyon **1.5 tur lock-to-lock** döner: bir yöne **270°** (`WHEEL_HALF_LOCK_DEG`).
- Açı ile oyun girdisi birebir bağlıdır:
  `steer = -wheelDeg / 270` (`wheelDegToSteer`).
  İşaret: ekranda **saat yönü = sağa dönüş = `steer -1`**
  (klavyedeki `D` ile aynı; `+1` sola dönüştür).
- Ön tekerlekler fizik açısını **1:1** gösterir (`STEER_GAIN = 1`), yani
  direksiyonun yarısı kadar çevirmek tekerleğin de yarısı kadar dönmesi demektir.
  Toplam oran ≈ **7.6:1** (270° direksiyon / 35.5° tekerlek).

## Dokunmatik his

- Parmak **jantı döndürür** (yatay kaydırma değil): merkez açısı izlenir.
- `TOUCH_ROTARY_GAIN = 2.25`: **~120°** rahat bir başparmak hareketi tam kilide
  yeter (270° çevirmek gerekmez).
- Parmak merkeze çok yakınsa (`TOUCH_MIN_ROTARY_RADIUS`) açı anlamsızlaşır; o
  bölgede yatay hareket yedek olarak kullanılır, direksiyon zıplamaz.
- Bırakınca **kendiliğinden merkezler**: üstel sönüm (`WHEEL_RETURN_TAU = 0.16 s`),
  kare hızından bağımsız, aşmaz; 5° altında tam 0'a oturur.
- **Merkez detent'i yalnızca çıktıya uygulanır.** Birikmiş açıya yazılırsa yavaş
  çevirmeler her karede sıfırlanır ve direksiyon "ölü" hisseder (regresyon testi:
  `steeringModel.test.ts` → "does not swallow a slow drag").
- Korna göbeği dönen parçanın **dışındadır**; tam kilitte bile yazı düz kalır.

## İlgili sabitler

| Sabit | Değer | Anlam |
| --- | --- | --- |
| `WHEEL_LOCK_TO_LOCK_TURNS` | 1.5 | Toplam tur |
| `WHEEL_HALF_LOCK_DEG` | 270 | Bir yöne açı |
| `TOUCH_ROTARY_GAIN` | 2.25 | Parmak derecesi → direksiyon derecesi |
| `WHEEL_RETURN_TAU` | 0.16 s | Merkezleme zaman sabiti |
| `WHEEL_CENTER_DETENT_DEG` | 5° | Düz kabul edilen ölü bölge |
| `STEER_GAIN` (`RoadCarFactory`) | 1 | Görsel tekerlek = fizik açısı |

## Doğrulama

```powershell
npm run dev
npm run verify:steer
```

Araç, gerçek pointer olaylarıyla jantı çevirir ve şunları ölçer: tam kilide
ulaşma, küçük/yavaş çevirmede tepki, bırakınca merkezleme, tutunca açının
korunması ve dönüş yönünün klavye `A`/`D` ile aynı olması.
