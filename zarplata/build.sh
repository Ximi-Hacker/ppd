#!/usr/bin/env bash
# Сборка APK без Android Studio (Ubuntu 24.04):
#   apt-get install aapt apksigner zipalign dalvik-exchange openjdk-21-jdk-headless zip
# Ключ подписи: KEYSTORE (по умолчанию ./zarplata.keystore, в git не хранится).
# Обновление поверх установленного приложения возможно только с тем же ключом.
set -euo pipefail
cd "$(dirname "$0")"
KS=${KEYSTORE:-zarplata.keystore}; PASS=${KEYSTORE_PASS:-zarplata}
FW=build/android-all-14-robolectric-10818077.jar
mkdir -p build
[ -f "$FW" ] || curl -fsSL -o "$FW" "https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/$(basename "$FW")"
OUT=$(mktemp -d build/out.XXXXXX); mkdir "$OUT/cls"
aapt2 compile --dir res -o "$OUT/res.zip"
aapt2 link -I "$FW" --manifest AndroidManifest.xml -A assets -o "$OUT/raw.apk" "$OUT/res.zip"
javac -nowarn --release 8 -classpath "$FW" -d "$OUT/cls" java/ua/shveya/zarplata/*.java
dalvik-exchange --dex --min-sdk-version=24 --output="$OUT/classes.dex" "$OUT/cls"
(cd "$OUT" && zip -q raw.apk classes.dex)
zipalign -f 4 "$OUT/raw.apk" "$OUT/aligned.apk"
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -storepass "$PASS" -alias app -keyalg RSA -keysize 2048 -validity 20000 -dname "CN=Zarplata"
apksigner sign --v4-signing-enabled false --ks "$KS" --ks-pass "pass:$PASS" --out Zarplata.apk "$OUT/aligned.apk"
apksigner verify --verbose Zarplata.apk
