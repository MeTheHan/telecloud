# TeleCloud Faz 4 — Tek Tık `TeleCloud-Setup.exe` Tasarımı (Onaylı)

- **Yaklaşım:** `esbuild` ile `desktop/daemon/index.ts` tek dosya (`src-tauri/resources/telecloud-daemon.cjs`) olarak paketlenir; orijinal dijital imzalı `node.exe` ile birlikte Tauri 2 `bundle.resources` içine alınır ve NSIS (`targets: ["nsis"]`, `installMode: "currentUser"`) ile tek parça `TeleCloud_1.0.0_x64-setup.exe` üretilir.
- **Neden Node SEA / `postject` değil:** İmzalı `node.exe`'yi yamalayarak Authenticode imzasını bozmamak ve Windows Defender yanlış pozitif riskini azaltmak için.
- **Güvenlik:** `src-tauri/resources/` tamamen `.gitignore` altındadır; `.env.local` içindeki uygulama API bilgileri yalnızca yerel derleme sırasında `telecloud-daemon.cjs` ve `dist/` içine gömülür, git deposuna asla yazılmaz.
- **Yaşam Döngüsü:** `src-tauri/src/lib.rs` uygulama açılırken sidecar'ı `CREATE_NO_WINDOW` (penceresiz) başlatır; sistem tepsisinden Çıkış / uygulama kapanışında `T:` diskini ayırır ve sidecar sürecini temizce sonlandırır.
- **Masaüstü UX:** `VirtualDrivePanel`, Tauri içinde `npm run drive:daemon` komutu yerine servis açılışını otomatik bekleyen akıcı bir yükleme durumu gösterir; `desktop/daemon/server.ts` `https://tauri.localhost` origin'ini de kabul eder.
- **Yayın:** Üretilen installer doğrulanır ve `v1.0.0` sürümüyle GitHub Releases'a yüklenir.
