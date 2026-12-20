# 3D Pro Park

Mobil öncelikli, **çevrimdışı** çalışan 3D park oyunu. Three.js ile gerçek zamanlı 3B sahnede araç sürüyor, dar park yerlerine manevra yapıyorsunuz. Capacitor ile Android'e paketlenebilir.

## Özellikler

- **51 bölüm:** 50 zorluk rampalı yol bölümü (`Bölüm 01` → `Bölüm 50`) + 1 bonus açık otopark (`AVM Otoparkı`)
- **Zorluk artışı:** İlerledikçe park yerleri daralır, engel / park aracı / duba sayısı artar, süre hedefi kısalır
- **6 oynanabilir araç:** Kompakt, spor, 2 kapılı SUV, 4 kapılı SUV, pickup ve kamyonet — her biri farklı renk paletiyle
- **3B garaj:** Araçları 360° inceleyin, renk seçin; seçim kalıcı olarak kaydedilir
- **4 kamera modu:** Takip, kuş bakışı genel, kuş bakışı araç yönlü ve izometrik
- **Yıldız sistemi:** Bölümü hedef sürede bitirirseniz 3, biraz geçersiz 2, geç bitirirseniz 1 yıldız
- **Sıfır tolerans çarpışma:** Görünür gövdeye herhangi bir temas (bariyer, araç, duba) kazadır ve bölüm baştan başlar
- **Dokunmatik + klavye:** Gerçekçi 1.5 tur direksiyon, gaz / fren / vites (D, R, N, P) ve korna
- **Çevrimdışı ve çok dilli:** İnternet bağlantısı gerekmez; Türkçe, İngilizce, Almanca, Fransızca ve İspanyolca arayüz
- **Ayarlar:** Ses açma / kapatma, ses seviyesi, dil seçimi, ilerlemeyi sıfırlama

## Kurulum

Gereksinimler: **Node.js 20.19+** (veya 22.12+) ve npm.

```bash
# Bağımlılıkları yükle
npm install

# Geliştirme sunucusunu başlat (http://localhost:5173)
npm run dev

# Üretim derlemesi (dist/)
npm run build

# Testler
npm test
```

### Android (APK)

Android projesi (`android/`) depoda hazırdır. Derlemek için Android Studio / JDK ve Android SDK gerekir.

```bash
# Web'i derle ve Android'e kopyala
npm run android:sync

# Hata ayıklama APK'sı üret
npm run android:apk

# Android Studio'da aç
npm run android:open
```

APK çıktısı `android/app/build/outputs/apk/debug/` altında oluşur. Ayrıntılar için: [`docs/android-install.md`](docs/android-install.md) ve [`docs/android-release.md`](docs/android-release.md).

### Kontroller

| Eylem | Dokunmatik | Klavye |
| --- | --- | --- |
| Direksiyon | Sol alttaki direksiyonu döndür | `A` / `D` veya sol / sağ ok |
| Gaz | Sağ alttaki **GAZ** | `W` / yukarı ok |
| Fren | Sağ alttaki **FREN** | Boşluk |
| Vites | D / R / N / P düğmeleri | `1`–`4`, `P`, `N`, `R` |
| Korna | Direksiyon göbeği | — |
| Kamera | Sağ üstteki **Kamera** | `C` |

> D ↔ R geçişi için araç neredeyse durmuş olmalıdır.

### Dokümantasyon

- [`docs/gameplay-rules.md`](docs/gameplay-rules.md) — çarpışma, kazanma / kaybetme kuralları
- [`docs/road-system.md`](docs/road-system.md) — yol / harita sistemi
- [`docs/steering.md`](docs/steering.md) — direksiyon modeli
- [`docs/adding-a-vehicle.md`](docs/adding-a-vehicle.md) — yeni araç ekleme
- [`docs/audio-licenses.md`](docs/audio-licenses.md) — ses lisansları

## Lisans

MIT — bkz. [`LICENSE`](LICENSE)

---

## Ekran Görüntüleri

| Oynanış | Garaj |
| --- | --- |
| ![Oynanış](docs/screenshots/gameplay.jpeg) | ![Garaj](docs/screenshots/garage.jpeg) |
| **Bölüm Seç** | **Ayarlar** |
| ![Bölüm Seç](docs/screenshots/level-select.jpeg) | ![Ayarlar](docs/screenshots/settings.jpeg) |
