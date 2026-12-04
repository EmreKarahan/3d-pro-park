# Android kurulum (debug APK)

Bu proje Capacitor 9 ile paketlenir. Web uygulaması `npm run build` ile `dist/`
altına üretilir, `npx cap sync android` bu dosyaları Android projesine kopyalar
ve Gradle APK'yı derler.

## Gereksinimler

| Araç | Sürüm | Not |
| ---- | ----- | --- |
| Node.js | 24+ (bu makinede 26) | Capacitor 9 zorunluluğu |
| JDK | 21 (LTS) | AGP 9 / Gradle 9 uyumlu sürüm |
| Android SDK | Platform 37, Build-Tools 36 | `ANDROID_HOME` tanımlı olmalı |

> **JDK 25 kullanmayın.** Makinede varsayılan `java` 25 ise Gradle uyumsuzluk
> çıkarabilir. Bu projede derleme şu şekilde yapılır (PowerShell):
>
> ```powershell
> $env:JAVA_HOME="C:\Program Files\Android\openjdk\jdk-21.0.8"
> ```

## Tek komutla APK

```powershell
$env:JAVA_HOME="C:\Program Files\Android\openjdk\jdk-21.0.8"
npm run android:sync
cd android
.\gradlew.bat assembleDebug
```

Çıktı:

```
android/app/build/outputs/apk/debug/app-debug.apk
```

Proje içine kopyalanmış hali: `release/app-debug.apk`.

## Telefona kurulum

### a) USB ile (önerilen)

1. Telefonda **Geliştirici seçenekleri → USB hata ayıklama** açık olsun.
2. Kabloyu takın, telefonda "USB hata ayıklamaya izin ver" onayını verin.
3. Kontrol: `adb devices` cihazı `device` olarak göstermeli.
4. Kur:

   ```powershell
   adb install -r release/app-debug.apk
   ```

### b) APK'yı dosya olarak aktararak

1. `app-debug.apk` dosyasını telefona kopyalayın (USB, e-posta, bulut...).
2. Telefonda dosyayı açın; "Bilinmeyen kaynaklardan yüklemeye izin ver"
   uyarısını onaylayın (Ayarlar → Uygulamalar → Özel erişim).
3. Kurulumu tamamlayın, uygulamayı "Master Parking" adıyla açın.

## Debug APK hakkında

- Debug anahtarıyla imzalanır; Google Play'e yüklenemez (bkz.
  `docs/android-release.md`).
- `chrome://inspect` ile WebView hata ayıklaması açıktır.
- Uygulama kimliği: `com.emre.parkmaster`.

## Sık karşılaşılan hatalar

| Belirti | Çözüm |
| ------- | ----- |
| `Unsupported class file major version` | `JAVA_HOME` JDK 21'e ayarlı değil. |
| `SDK location not found` | `ANDROID_HOME` tanımlayın veya `android/local.properties` içine `sdk.dir=...` yazın. |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | Cihazda farklı imzalı kurulum var: `adb uninstall com.emre.parkmaster` sonra tekrar kurun. |
| Beyaz ekran | `npm run android:sync` çalıştırılmadan APK derlenmiş; tekrar sync + build yapın. |
