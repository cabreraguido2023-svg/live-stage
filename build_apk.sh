#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export PATH="$JAVA_HOME/bin:$HOME/Android/gradle-8.10.2/bin:$ANDROID_HOME/platform-tools:$PATH"

echo "[1/3] Syncing web assets into Android bundle..."
ASSETS="${DIR}/android-app/app/src/main/assets/www"
mkdir -p "$ASSETS"
cp -f "${DIR}/web/index.html" "${DIR}/web/styles.css" "${DIR}/web/songbook-engine.js" \
      "${DIR}/web/cloud-sync.js" "${DIR}/web/app.js" "${DIR}/web/icon.svg" \
      "${DIR}/web/worship-catalog.json" "$ASSETS/"

python3 - <<'PY' "${DIR}" "${ASSETS}"
import hashlib, os, sys
root, assets = sys.argv[1], sys.argv[2]
h = hashlib.sha256()
for fn in ("index.html", "styles.css", "songbook-engine.js", "cloud-sync.js", "app.js", "icon.svg"):
    h.update(open(os.path.join(root, "web", fn), "rb").read())
ui_hash = h.hexdigest()[:12]
idx = os.path.join(assets, "index.html")
txt = open(idx, "r", encoding="utf-8").read()
txt = txt.replace("</head>", f'<script>window.__BUNDLED_UI_HASH__="{ui_hash}";</script>\n</head>')
open(idx, "w", encoding="utf-8").write(txt)
print(f"Android assets synced (uiHash={ui_hash})")
PY

echo "[2/3] Building Live-Stage.apk..."
cd "${DIR}/android-app"
gradle assembleDebug --no-daemon

APK_SRC="${DIR}/android-app/app/build/outputs/apk/debug/app-debug.apk"
APK_OUT="${DIR}/Live-Stage.apk"
cp -f "$APK_SRC" "$APK_OUT"

echo "[3/3] Generating ota-manifest.json..."
python3 - <<'PY' "${DIR}"
import hashlib, json, os, re, sys
root = sys.argv[1]
h = hashlib.sha256()
for fn in ("index.html", "styles.css", "songbook-engine.js", "cloud-sync.js", "app.js", "icon.svg"):
    h.update(open(os.path.join(root, "web", fn), "rb").read())
ui_hash = h.hexdigest()[:12]
cat_raw = open(os.path.join(root, "web/worship-catalog.json"), "rb").read()
cat_hash = hashlib.sha256(cat_raw).hexdigest()[:12]
cat_cnt = int(json.loads(cat_raw.decode("utf-8")).get("count", 0))
apk_hash = hashlib.sha256(open(os.path.join(root, "Live-Stage.apk"), "rb").read()).hexdigest()[:12]
gr = open(os.path.join(root, "android-app/app/build.gradle.kts"), "r", encoding="utf-8").read()
vc = int(re.search(r"versionCode\s*=\s*(\d+)", gr).group(1))
vn = re.search(r'versionName\s*=\s*"([^"]+)"', gr).group(1)
manifest = {
    "uiHash": ui_hash,
    "apkVersionCode": vc,
    "apkVersionName": vn,
    "apkHash": apk_hash,
    "apkUrl": "Live-Stage.apk",
    "catalogHash": cat_hash,
    "catalogCount": cat_cnt,
}
open(os.path.join(root, "ota-manifest.json"), "w", encoding="utf-8").write(json.dumps(manifest, indent=2) + "\n")
print(f"ota-manifest.json generado (Live Stage v{vn} vc={vc} uiHash={ui_hash} catalog={cat_cnt})")
PY

ls -lh "$APK_OUT"
echo "APK listo en: $APK_OUT"
