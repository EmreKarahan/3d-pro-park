# Android yayın (release) hazırlığı

Bu belge **kod değişikliği içermez**. Debug APK'yı imzalı, mağazaya
gönderilebilir bir sürüme çevirmek için gereken adımları ve mağaza
gereksinimlerini listeler.

Mevcut durum:

| Alan | Değer |
| ---- | ----- |
| Uygulama adı | Master Parking |
| `applicationId` | `com.emre.parkmaster` |
| Sürüm | `versionCode 1`, `versionName "1.0"` |
| minSdk / targetSdk / compileSdk | 26 / 37 / 37 |
| İmzalama | Debug anahtarı (Play'e yüklenemez) |
| Paketleme | Yalnızca web içeriği, native kod yok |

---

## 1. Keystore oluşturma

Keystore **repoya girmez**; kaybedilirse uygulama bir daha güncellenemez.
Güvenli bir yerde (parola yöneticisi + yedek) saklayın.

```powershell
keytool -genkeypair -v `
  -keystore master-parking-release.jks `
  -alias masterparking `
  -keyalg RSA -keysize 4096 -validity 10000 `
  -storetype JKS
```

Sorulacaklar: keystore parolası, anahtar parolası, ad/organizasyon/şehir/ülke.

> Play App Signing kullanıyorsanız (önerilir) bu anahtar "upload key" olur;
> gerçek imzalama anahtarını Google saklar.

## 2. `keystore.properties` (repoya girmez)

Proje kökünde, `.gitignore` kapsamında:

```properties
storeFile=../master-parking-release.jks
storePassword=***
keyAlias=masterparking
keyPassword=***
```

`android/app/build.gradle` içine eklenecek blok (örnek):

```gradle
def keystoreProperties = new Properties()
def keystorePropertiesFile = rootProject.file('keystore.properties')
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
}

android {
    signingConfigs {
        release {
            storeFile file(keystoreProperties['storeFile'])
            storePassword keystoreProperties['storePassword']
            keyAlias keystoreProperties['keyAlias']
            keyPassword keystoreProperties['keyPassword']
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            minifyEnabled true
            shrinkResources true
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }
}
```

`keystore.properties` ve `*.jks` / `*.keystore` dosyaları `.gitignore`'da
olmalı (kontrol: `git check-ignore -v keystore.properties`).

## 3. Sürüm numarası

Her mağaza yüklemesinde `versionCode` artmalı:

```gradle
defaultConfig {
    versionCode 2        // her yüklemede +1
    versionName "1.1"    // kullanıcıya görünen
}
```

Sürüm adını `package.json` ile aynı tutmak isterseniz build sırasında
okuyabilirsiniz; şu an iki yerde elle güncellenir.

## 4. Release derleme

```powershell
$env:JAVA_HOME="C:\Program Files\Android\openjdk\jdk-21.0.8"
npm run android:sync
cd android
.\gradlew.bat clean
.\gradlew.bat bundleRelease      # Play için AAB
.\gradlew.bat assembleRelease    # doğrudan APK dağıtımı için
```

Çıktılar:

```
android/app/build/outputs/bundle/release/app-release.aab
android/app/build/outputs/apk/release/app-release.apk
```

Doğrulama:

```powershell
# İmzayı kontrol et (apksigner SDK build-tools içinde)
& "$env:ANDROID_HOME\build-tools\36.0.0\apksigner.bat" verify --print-certs `
  android\app\build\outputs\apk\release\app-release.apk
```

## 5. R8 / ProGuard

- Capacitor 9 şablonu release'te `minifyEnabled true` ile gelir.
- WebView köprüsü JavaScript'ten çağrıldığı için `@JavascriptInterface`
  metotları korunmalıdır. Capacitor'ün kendi consumer ProGuard kuralları
  bunu sağlar; ek plugin ekledikçe release derlemesini **mutlaka cihazda
  test edin** (R8 hataları yalnızca release'te görünür).
- Hata alırsanız `android/app/proguard-rules.pro` içine ilgili sınıf için
  `-keep` ekleyin, çözümü körlemesine `minifyEnabled false` yapmayın.

## 6. Google Play gereksinimleri (kontrol listesi)

| Gereksinim | Durum / not |
| ---------- | ----------- |
| **64-bit desteği** | Uygulama native kütüphane içermiyor (saf WebView); ek ABI gerekmez. İleride native plugin eklenirse `arm64-v8a` şart. |
| **Hedef API** | `targetSdk 37`. Play, yeni uygulamalarda güncel API ister; yükleme sırasında Play Console'un istediği seviyeyi doğrulayın. |
| **AAB** | Play yalnızca `.aab` kabul eder. |
| **Gizlilik politikası** | Zorunlu. Uygulama hesap açmıyor, kişisel veri toplamıyor, reklam/analitik yok; politika bunu açıkça söylemeli. |
| **Veri güvenliği formu** | "Veri toplamıyor / paylaşmıyor" olarak doldurulabilir. İleride analitik eklenirse güncellenmeli. |
| **İçerik derecelendirmesi** | IARC anketi; şiddet/kan/kumar yok → genellikle "Herkes" (3+). |
| **Ekran görüntüleri** | En az 2 telefon ekran görüntüsü (16:9 veya 9:16, min 1080 px). Oyun yatay olduğu için yatay kareler tercih edin. |
| **Uygulama ikonu** | 512×512 PNG (Play Console ayrıca ister). `assets/app-icons/icon-only.png` kaynak alınabilir. |
| **Öne çıkan görsel** | 1024×500 PNG/JPG. |
| **Kısa/uzun açıklama** | Türkçe + İngilizce; anahtar kelime doldurmayın. |
| **Hedef kitle** | Çocuklara yönelik değilse "13+" seçin; çocuk programına dahil edilirse Families politikası ek şartlar getirir. |
| **Test izleme** | Yeni kişisel hesaplar için kapalı testte minimum sayıda test kullanıcısı ve gün şartı vardır; Play Console güncel kuralını gösterir. |

## 7. Lisans kontrolü (yayın öncesi zorunlu)

`assets/LICENSES.md` ve `docs/audio-licenses.md` gözden geçirilmeli:

| Varlık | Durum |
| ------ | ----- |
| Araç GLB modelleri (`FREE_CAR_01`, `SPORT_CAR_01`, `SUV_4DOOR_01`, `SUV_CAR_01`, `FREE_PICKUP_TARP_01`, `FREE_TRUCK_01`) | ⚠️ **"FREE car asset pack"** kaynaklı; ticari kullanım ve yeniden dağıtım hakkı **doğrulanmadan yayına çıkmayın**. Paket şartları belirsizse CC0 modellerle (Kenney / Quaternius) değiştirin. |
| Korna sesi (`dragon-studio-car-honk-386166.mp3`) | ✅ Pixabay Content License, ticari kullanım serbest, atıf opsiyonel. |
| İkon ve splash | ✅ Bu projede `tools/make-app-icon.cjs` ile sıfırdan üretildi; üçüncü taraf görsel/font yok. |
| Motor sesi | Henüz yok (`placeholder: true`), sessiz. |
| Harita/kaplama görselleri | Yer tutucu; üretimde kendi ürettiğiniz veya lisanslı dosyalarla değiştirin. |

Karar: **Model lisansı netleşmeden ticari yayın yapılmamalı.** Değişim
gerekiyorsa yalnızca `src/content/manifest/assets.ts` ve `public/assets/`
yolları değişir, oyun kodu etkilenmez.

## 8. Yayın öncesi son kontrol

- [ ] `npm run typecheck` ve `npm test` temiz
- [ ] `npm run build` + `npx cap sync android` güncel
- [ ] Release AAB telefonda (Play internal testing) kuruldu ve açıldı
- [ ] Yatay kilit, tam ekran, çentik/güvenli alan doğru
- [ ] Geri tuşu: oyun → menü → ana ekran → çıkış onayı
- [ ] Arka plana alınca ses/loop duruyor, dönünce devam ediyor
- [ ] Korna, çarpışma sesi, fren sesi çalışıyor
- [ ] Uçak modunda (offline) açılıyor
- [ ] Keystore yedeği alındı, şifreler repoda değil
- [ ] Gizlilik politikası URL'si hazır
