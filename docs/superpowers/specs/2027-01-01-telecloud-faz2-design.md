# TeleCloud — Faz 2 (Masaüstü Uygulaması & Gerçek `T:` Sanal Diski) Tasarım Dokümanı

## 1. Amaç ve Neden

Küçük SSD'li (ör. 128–256 GB) ama oyun oynamayan kullanıcıların bilgisayarlarındaki depolama sorununu kökten bitirmek. Faz 1'de kurduğumuz Web + Mobil PWA ile **%100 aynı `TeleCloud Index v1` ve `TCV1` şifreleme protokolünü** paylaşan **TeleCloud Desktop**, Windows Dosya Gezgini'nde (Bu Bilgisayar) gerçek bir **`T:` sürücüsü** oluşturur:

- `T:\` diskine sürüklenen fotoğraf, video, PDF ve belgeler otomatik olarak kullanıcının Telegram hesabındaki `TeleCloud Drive` kanalına yüklenir ve SSD'de neredeyse **sıfır kalıcı yer** kaplar.
- Telefondaki TeleCloud PWA'dan yüklenen dosyalar saniyeler içinde bilgisayardaki `T:\` sürücüsünde görünür; `T:\` sürücüsünde yapılan klasör/dosya değişiklikleri telefona yansır.
- Ekstra çekirdek sürücüsü (`WinFsp` / `Dokan` vb.) kurulumu gerektirmez; Windows'un yerleşik WebDAV (`WebClient`) katmanıyla çalışır (macOS Finder ve Linux Files ile de uyumludur).

---

## 2. Hedefler, Kapsam Dışı ve Anti-Hedefler

### Hedefler (Faz 2)
- **Tek tıkla `T:` sürücüsü bağlama/ayırma:** Masaüstü uygulaması ve sistem tepsisi menüsü üzerinden tek tıkla Dosya Gezgini'nde `T:` (veya boş bir sürücü harfi) bağlanır; Explorer "10 TB boş" sanal kapasite gösterir.
- **Tek Telegram Bağlantısı (Sıfır Çakışma) *(bizim kararımız)*:** Masaüstü modunda yalnızca yerel `desktop/daemon` Telegram MTProto bağlantısını ve `StringSession` oturumunu yönetir (çift bağlantıdan doğan `AUTH_KEY_DUPLICATED` hatasını engeller). React arayüzü masaüstünde yerel Kontrol API'si (`DaemonTransport`) üzerinden aynı `TelegramTransport` sözleşmesiyle konuşur; Web/Mobil PWA kendi doğrudan tarayıcı bağlantısını kullanmaya devam eder.
- **Windows Explorer %100 uyumlu WebDAV (RFC 4918 + `LOCK`/`UNLOCK` + Yazma Tamponu):**
  - Windows Explorer'ın 0 baytlık `PUT` → `LOCK` → gerçek veri `PUT` → `UNLOCK` akışını yerel yazma tamponunda (staging) birleştirir; Telegram'a tek seferde temiz yükleme yapar.
  - `GET` isteklerinde HTTP `Range` (`206 Partial Content`) desteği ile videolar VLC / Windows Media Player'da `T:\` üzerinden doğrudan atlamalı oynatılabilir.
  - **Güvenli silme & üzerine yazma *(bizim kararımız)*:** Explorer WebDAV'da Geri Dönüşüm Kutusu kullanmadığı için `T:\` üzerindeki `DELETE` işlemi dosyayı kalıcı yok etmek yerine TeleCloud **Çöp Kutusu'na (`trashedAt`)** taşır. Var olan bir dosyanın üzerine yazıldığında (`PUT` / `MOVE`) mevcut öğe yerinde güncellenir ve yeni yükleme başarıyla bitince eski Telegram parçaları silinir.
- **Akıllı SSD LRU Önbelleği (`LocalDiskCache`):**
  - Kullanıcının seçebileceği üst sınır (varsayılan **1 GB**; seçenekler: 512 MB / 1 GB / 2 GB / 5 GB).
  - Dosyalar disk akışıyla (`fs.createReadStream` / `fs.createWriteStream`) okunup yazılır. Tek bir dosya önbellek sınırından büyükse açık/kirli olduğu sürece geçici olarak sınırı aşmasına izin verilir; kullanımı bitip temiz (`clean`) duruma geçince ilk LRU turunda temizlenerek SSD tekrar sınırın altına indirilir.
  - Henüz Telegram'a yüklenmemiş kirli (`dirty`) dosyalar **asla** otomatik silinmez.
- **Cihazlar Arası Senkronizasyon *(bizim kararımız)*:**
  - Daemon her 15 saniyede bir (ve elle yenilemede) uzak indeksi kontrol edip `mergeIndexes()` ile yerel görünümü günceller; her yazma öncesi pull-merge-push uygulanır.
- **Kasa (`T:\Kasa`) Sıfır-Düz-Metin Disk Politikası *(bizim kararımız)*:**
  - Varsayılan olarak `T:\` yalnızca normal dosyaları gösterir.
  - Kullanıcı Kasa kilidini açıp "Kasa'yı `T:\Kasa` altında göster" seçeneğini açtığında Kasa klasörü görünür; ancak önbellekteki tüm Kasa dosyaları SSD'de **her zaman `TCV1` şifreli** saklanır (ani kapanma/elektrik kesintisinde diskte düz metin kalmaz) ve yalnızca bellekteki anahtarla anlık çözülür. Kasa kilitlenirken veya çıkılırken bekleyen yüklemeler tamamlanır.
- **Tauri 2 Masaüstü Kabuğu & Sistem Tepsisi:**
  - Faz 1'in animasyonlu React arayüzünü Tauri 2 masaüstü penceresine ve sistem tepsisine taşır; yan menüye/Ayarlar'a yalnızca masaüstünde görünen **"Sanal Disk (`T:`)"** yönetim paneli eklenir.
- **Windows 50 MB WebClient Limiti Yardımcısı:**
  - Windows'un varsayılan 50 MB WebClient indirme sınırını algılar ve kullanıcının onayıyla 4 GB'a yükselten tek tık yardımcı sunar.
- **\$0 Sunucu Maliyeti & Yalnızca `127.0.0.1`:** Sunucu yalnızca yerel makineye açıktır.

### Kapsam Dışı (Faz 2 Non-Goals)
- Çekirdek düzeyinde dosya sistemi sürücüsü (`WinFsp`, `Dokan`, `macFUSE`) yazmak veya kurmak.
- Çevrimdışı yazma kuyruğu (çevrimdışıyken önbellekteki dosyalar salt-okunur açılır, yeni yazmalar güvenli `503` ile reddedilir).
- Oyunları, sanal makineleri veya yüksek rastgele I/O isteyen veritabanlarını `T:\` üzerinden çalıştırmak.

### Anti-Hedefler
- Henüz Telegram'a yüklenmemiş bir dosyayı LRU temizliğiyle silmek.
- Kasa dosyalarını SSD'de şifresiz saklamak.
- `0.0.0.0` üzerinden sanal diski yerel ağa açmak.
- Windows/macOS çöp dosyalarıyla (`desktop.ini`, `Thumbs.db`, `.DS_Store`, `._*`, `~$*`) Telegram kanalını kirletmek.

---

## 3. Kısıtlar ve Teknik Gerçekler

1. **Windows WebClient Servisi:** `net use T: http://127.0.0.1:<port>/dav` için `WebClient` servisi aktif olmalıdır. Uygulama servis durumunu kontrol eder ve durmuşsa başlatma/etkinleştirme rehberi sunar.
2. **Geçici OS Çöp Dosyaları Filtresi:** `desktop.ini`, `Thumbs.db`, `.DS_Store`, `._*`, `~$*` dosyaları yerel geçici bellekte karşılanır, Telegram'a asla gönderilmez.
3. **Hız Sınırı (`FLOOD_WAIT`):** Arka plandaki yükleme işçisi en fazla 3 eşzamanlı transferle çalışır ve `FLOOD_WAIT_X` sürelerine kesinlikle uyar.
4. **Kapanış Güvenliği:** Uygulama kapanırken `T:` sürücüsünü temizce ayırır (`unmount`) ve aktif yüklemeler varsa güvenli bekleme yapar.

---

## 4. Değerlendirilen Yaklaşımlar

| Yaklaşım | Açıklama | Artıları | Eksileri |
| --- | --- | --- | --- |
| **Yaklaşım A *(Seçilen)*** | Tauri 2 Masaüstü + Yerel WebDAV (`127.0.0.1`) `T:` Sürücüsü + Ortak TypeScript Çekirdeği + Akıllı LRU SSD Önbelleği | Ek çekirdek sürücüsü yok; Faz 1 ile %100 aynı protokol; Windows/macOS/Linux uyumlu; hızlı teslimat | Windows WebClient 50 MB varsayılan sınırı (4 GB yükseltme yardımcısıyla aşılır); oyun/veritabanı için değil |
| **Yaklaşım B** | Rust + WinFsp Çekirdek Sürücüsü | Boyut sınırı yok, çekirdek düzeyinde FS uyumluluğu | Yönetici izniyle WinFsp kurulumu zorunlu; tüm motor Rust'ta sıfırdan yazılır |

**Seçim:** Kullanıcı onayıyla **Yaklaşım A** seçilmiştir.

---

## 5. Mimari

```mermaid
flowchart LR
    Explorer["Windows Dosya Gezgini\n(T: Sürücüsü / WebClient)"] --> DAV["Yerel WebDAV Sunucusu\n(127.0.0.1:47821, RFC 4918 + LOCK/UNLOCK)"]
    UI["Tauri 2 Masaüstü Uygulaması\n(Faz 1 React UI + Sistem Tepsisi)"] --> Control["Yerel Kontrol API\n(127.0.0.1:47821/_telecloud)"]
    DAV --> Cache["Akıllı LRU SSD Önbelleği\n(Kirli/Temiz + Kasa TCV1 Şifreli Disk)"]
    Control --> Cache
    Cache --> Sync["Ortak TeleCloud Çekirdeği\n(Index v1 + TCV1 + TransferQueue)"]
    Sync --> TG["Kullanıcının Telegram Hesabı\n(Özel Kanal: TeleCloud Drive)"]
```

### Temel Bileşenler
1. **Ortak Protokol Çekirdeği (`src/lib/`):** `indexSync.ts`, `crypto.ts`, `transferQueue.ts` ve `telegram/` modülleri tarayıcı PWA ile masaüstü daemon arasında doğrudan paylaşılır.
2. **Akıllı SSD Önbellek (`desktop/daemon/diskCache.ts`):**
   - Önbellek klasörü: `%LOCALAPPDATA%\TeleCloud\cache`.
   - `state: 'clean' | 'dirty' | 'uploading'`, `size`, `lastAccessedAt` takibi; yalnızca `clean` kayıtlar LRU sırasıyla silinir.
   - Kasa dosyaları diskte her zaman `TCV1` şifreli tutulur.
3. **Windows-Uyumlu WebDAV Sunucusu (`desktop/daemon/webdavServer.ts`):**
   - Yalnızca `127.0.0.1` üzerinde dinler.
   - `OPTIONS`, `PROPFIND` (Depth 0/1 + `10 TB` sanal boş alan), `GET` (HTTP `Range` `206` destekli), `HEAD`, `PUT` (0-bayt + yazma tamponu), `MKCOL`, `DELETE` (Çöp Kutusu yumuşak silme), `MOVE`, `COPY`, `LOCK`, `UNLOCK`, `PROPPATCH`.
   - OS çöp dosyalarını yerel geçici bellekte emer.
4. **Sürücü Bağlayıcı & Windows Yardımcıları (`desktop/daemon/mountManager.ts`):**
   - Boş sürücü harflerini (`T:`, `Z:`, `Y:`...) algılar, `net use` ile bağlar/ayırır, `WebClient` servis durumunu ve `FileSizeLimitInBytes` kayıt defteri değerini okur.
5. **Masaüstü Köprüsü & Tauri 2 Kabuğu (`src/lib/telegram/daemonTransport.ts`, `src/components/VirtualDrivePanel.tsx`, `src-tauri/`):**
   - `DaemonTransport`: Masaüstünde yerel kontrol API'sine bağlanır, `T:` bağla/ayır, önbellek limiti, WebClient 4 GB yardımcısı ve `T:\Kasa` aç/kapat kontrollerini sunar.
   - `src-tauri/`: Tauri 2 penceresi + Nano Banana logolu sistem tepsisi + daemon yaşam döngüsü yönetimi.

---

## 6. Uygulamacıya (Builder) Bırakılan Kararlar

- WebDAV XML oluşturma/ayrıştırma yardımcılarının iç yapısı
- Kontrol API uç noktalarının tam JSON şeması ve güvenlik token'ı (rastgele oturum başlığı ile localhost CSRF koruması)
- Tauri sidecar / yerel daemon başlatma ve kapanışta otomatik `unmount` ayrıntıları
- Mock transport + gerçek `127.0.0.1` HTTP WebDAV istemcisiyle uçtan uca entegrasyon testleri
