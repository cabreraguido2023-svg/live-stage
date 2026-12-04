<p align="center">
  <img src="docs/assets/icon.svg" alt="Live Stage" width="84" height="84" />
</p>

<h1 align="center">Live Stage</h1>

<p align="center">
  <strong>Cancionero en vivo, gestión de bandas, pads ambientales y control M-VAVE / Valeton GP-200 para Android.</strong>
</p>

<p align="center">
  <a href="https://livestage-labs.github.io/live-stage/">
    <img src="https://img.shields.io/badge/Portal_Oficial-Descargar_APK-355BFF?style=for-the-badge&logo=android&logoColor=white" alt="Portal Oficial de Descarga" />
  </a>
  <a href="https://github.com/livestage-labs/live-stage/releases/latest">
    <img src="https://img.shields.io/github/v/release/livestage-labs/live-stage?style=for-the-badge&color=10b981&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Android-7.0%2B-0ea5e9?style=for-the-badge" alt="Android 7.0+" />
  <img src="https://img.shields.io/badge/Firma-Release_V2%2FV3-6366f1?style=for-the-badge" alt="Release Signed V2/V3" />
</p>

---

## Descarga oficial

- **Portal oficial de descarga:** [https://livestage-labs.github.io/live-stage/](https://livestage-labs.github.io/live-stage/)
- **Descarga directa (último Release firmado):** [Live-Stage.apk](https://github.com/livestage-labs/live-stage/releases/latest/download/Live-Stage.apk)

---

## Capturas reales

<p align="center">
  <img src="docs/assets/screen-song-viewer.jpg" alt="Visor de canciones con acordes" width="185" />
  <img src="docs/assets/screen-mvave.jpg" alt="M-VAVE Studio" width="185" />
  <img src="docs/assets/screen-songbook.jpg" alt="Cancionero 250+ temas" width="185" />
  <img src="docs/assets/screen-pads.jpg" alt="Pads Ambientales" width="185" />
</p>

---

## Qué incluye Live Stage

- **Cancionero de 250+ temas offline:** Biblioteca principal sincronizable en un toque, búsqueda instantánea por título o letra, favoritas, etiquetas y creación/edición completa de canciones.
- **Visor de escenario en vivo:** Letras y acordes de alto contraste, transposición instantánea de tonalidad, cejilla (capo), auto-scroll, BPM y diagramas de acordes (guitarra, piano, bajo, ukelele y charango).
- **M-VAVE Studio (M-EFCS):** Control por **Bluetooth BLE**, **USB** y **Modo Offline** con cadena de señal trenzada siempre visible arriba, módulos **M-VAVE Stock** y **Stompbox 3D**, faders táctiles, perillas con bloqueo de 2 toques anti-accidentes, escenas y personalización completa.
- **Valeton GP-200 Rig integrado:** Editor visual 3D integrado para ajustar presets directo desde la app.
- **Pads Ambientales y Estudio:** Atmósferas continuas (*Warm Analog*, *Shimmer Cathedral*, *Soft Choir*) en las 12 tonalidades con crossfade suave, afinador, escalas y círculo de quintas.
- **Bandas, Eventos y Chats:** Gestión de equipos, listas de eventos compartidas y chats grupales/directos sincronizados en la nube.
- **Actualizaciones OTA sin caché:** La app verifica el último commit publicado en GitHub y actualiza tanto la interfaz como el APK directo a la última versión.

---

## Verificación de firma Release

Todos los APK oficiales están compilados en modo **Release** (`isDebuggable = false`) y firmados con el certificado privado de **Live Stage Labs** (`RSA-4096`, esquemas **APK Signature V2 + V3**):

- **Signer DN:** `CN=Live Stage Labs, OU=Audio Engineering, O=Live Stage Labs, L=Argentina, C=AR`
- **Certificate SHA-256:** `99:A1:94:95:5E:44:36:ED:D4:79:3B:04:B0:6A:B9:24:60:6D:69:D8:43:20:40:A7:9B:F4:09:BA:8B:A0:DF:F0`

---

## Compilación local (Android)

```bash
bash build_apk.sh
```

Si existe `~/.config/livestage-labs/signing/signing.properties`, Gradle firma automáticamente el `app-release.apk` con la keystore privada y actualiza `Live-Stage.apk` y `ota-manifest.json`.
