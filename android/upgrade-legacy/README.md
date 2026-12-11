# Сборка Seele Android 4.12

Здесь находятся исходники веб-моста, офлайн-режима и загрузчика Android 4.7. Скрипт собирает их в `classes2.dex`. Основной `classes.dex`, ресурсы и нативные библиотеки берутся из [опубликованного APK 4.7](https://github.com/Fryzzlik/Seele-Music/releases/download/v5.2.4/Seele-Android-4.7.apk). Java-исходники этого основного DEX отсутствуют. Каталог `android/src` содержит отдельно собираемую версию приложения.

При сборке 4.12 скрипт также меняет настройку фокуса звука в основном DEX. Android может приглушить музыку на время короткого уведомления. При полной потере фокуса плеер по-прежнему ставит музыку на паузу.

Для сборки нужны зависимости веб-плеера (`npm ci` в корне), JDK, Apktool 3, Android SDK Platform 35 и Android Build Tools с D8 и Zipalign.

```powershell
./android/upgrade-legacy/build.ps1 -BaseApk './Seele-Android-4.11.apk' `
  -ApktoolJar 'C:/tools/apktool.jar' -JavaHome 'C:/tools/jdk' `
  -AndroidJar 'C:/tools/android-sdk/platforms/android-35/android.jar' `
  -BuildTools 'C:/tools/android-sdk/build-tools/35.0.0' `
  -Version '4.12' -VersionCode 40 -Output './Seele-Android-4.12-unsigned.apk'
```

Для подписи укажи `-KeyStore` и `-KeyAlias`. Скрипт берёт пароль из переменной окружения `SEELE_APK_KEYSTORE_PASSWORD`. Для установки поверх официальной версии нужен тот же сертификат подписи. Для новой версии увеличь `-VersionCode` и `-Version`.
