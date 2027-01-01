# TeleCloud — Faz 1 (Web + Mobil PWA) Tasarım Dokümanı

## 1. Amaç ve Neden

İnsanların telefon ve bilgisayarlarındaki depolama sorununu **sıfır sunucu maliyetiyle** çözmek. `caamer20/Telegram-Drive` gibi mevcut projeler güçlü olsa da sıradan kullanıcılar için iki büyük engel taşır:

1. Her kullanıcının `my.telegram.org` üzerinden kendi `api_id` ve `api_hash` anahtarını oluşturması gerekir.
2. Yalnızca kurulum gerektiren masaüstü/Android uygulamalarına odaklıdır; telefonda (özellikle iOS dahil) kurulumsuz anında erişim sunmaz.

**TeleCloud**, teknik bilgi gerektirmeden telefon numarası veya QR kod ile giriş yapılan, kullanıcının kendi Telegram hesabını sınırsız bulut sürücüye dönüştüren bir **Web + Mobil (PWA)** uygulamasıdır. Veri ve indeks formatı en baştan **Faz 2 (Bilgisayarda Gerçek Sanal Disk / `T:` Sürücüsü)** ile %100 uyumlu olacak şekilde tasarlanır.

---

## 2. Hedefler, Kapsam Dışı ve Anti-Hedefler

### Hedefler (Faz 1)
- **\$0 sunucu maliyeti:** Tamamen statik frontend uygulaması (Cloudflare Pages, Vercel veya GitHub Pages ücretsiz katmanında barındırılabilir). Hiçbir dosya veya kullanıcı verisi bizim sunucumuzdan geçmez; tarayıcı doğrudan Telegram'a bağlanır.
- **Sıfır teknik bilgiyle giriş:** Kullanıcılar tıpkı Telegram Web'de olduğu gibi telefon numarası + giriş kodu (+ varsa 2FA şifresi) veya QR kod ile giriş yapar. İleri düzey kullanıcılar için Ayarlar → Gelişmiş altında isteğe bağlı kendi `api_id` / `api_hash` girme seçeneği bulunur.
- **Otomatik kurulum:** İlk girişte uygulama, kullanıcının Telegram hesabında otomatik olarak tek bir özel kanal (`TeleCloud Drive`) oluşturur ve dosya indeksini başlatır. Kullanıcı hiçbir manuel kanal veya ayar işlemi yapmaz.
- **Modern bulut sürücü deneyimi:** Klasör oluşturma, taşıma, yeniden adlandırma, yıldızlama (favoriler), çöp kutusu (geri yükleme / kalıcı silme), anlık arama, sürükle-bırak yükleme, çoklu dosya/klasör yükleme ve oturum içi duraklat/devam et destekli transfer kuyruğu.
- **Medya önizleme ve akış:** Fotoğraf galerisi ve küçük resimler (thumbnail), ses oynatıcı, PDF görüntüleyici ve tarayıcı destekli video formatlarında (MP4/WebM) parça parça (range-based) oynatma. Desteklenmeyen formatlarda (MKV, AVI vb.) veya iOS Safari kenar durumlarında temiz bir "İndir / Harici Oynat" geçişi sunulur.
- **2 GB üstü büyük dosya desteği:** Telegram'ın normal hesaplar için 2 GB olan tek dosya sınırını aşan dosyalar istemci tarafında otomatik parçalanır (1.9 GB'lık parçalar) ve indirilirken otomatik birleştirilir.
- **Varsayılan erişilebilirlik + Tek Parolalı "Kasa (Vault)" Şifrelemesi *(bizim kararımız)*:**
  - Normal dosyalar varsayılan olarak şifresiz saklanır (hızlı akış, kolay önizleme ve Telegram uygulamasından da doğrudan yedek erişim için).
  - Hassas belgeler için hesap genelinde tek parolayla kilitlenen **Kasa (Vault)** alanı bulunur (oturum başına bir kez kilidi açılır). Kasa içindeki dosyaların içeriği, dosya adları ve küçük resimleri tarayıcıda **AES-256-GCM** ile şifrelenerek yüklenir; parola asla sunucuya veya Telegram'a gönderilmez.
- **Mobil öncelikli PWA:** iOS, Android ve masaüstü tarayıcılarda kusursuz çalışan responsive arayüz; "Ana Ekrana Ekle" (PWA) desteği ve çevrimdışı modda önbelleğe alınmış dosya listesini/küçük resimleri salt-okunur görüntüleme.
- **Dil desteği:** Varsayılan Türkçe, ek olarak İngilizce.

### Kapsam Dışı (Faz 1 Non-Goals)
- **Bilgisayarda gerçek OS disk sürücüsü (`T:` / WinFsp / FUSE):** Tarayıcıların güvenlik modeli buna izin vermez. Bu özellik **Faz 2** kapsamında ayrı bir hafif masaüstü uygulaması olarak, Faz 1'in tanımladığı `TeleCloud Index v1` protokolünü kullanarak inşa edilecektir.
- **Sunucu tabanlı herkese açık indirme linki:** Sıfır bant genişliği ve sıfır sunucu maliyeti kuralını korumak için Faz 1'de ara sunucu üzerinden link paylaşımı yoktur.
- **Çevrimdışı değişiklik kuyruğu veya çevrimdışı dosya sabitleme:** Çevrimdışı modda yalnızca önbellekteki liste ve küçük resimler salt-okunur görüntülenir.
- **Sayfa yenilemesi sonrası transfer devam ettirme:** Duraklat/devam et aktif tarayıcı oturumu içinde çalışır; mobil depolama kotalarını şişirmemek için çok GB'lık geçici dosyalar IndexedDB/OPFS'ye kopyalanmaz.
- **Çok kullanıcılı ortak çalışma / ekip sürücüsü** ve **oyun/yüksek IOPS uygulamalarını doğrudan buluttan çalıştırma.**

### Anti-Hedefler (Başarısızlık Kriterleri)
- Kullanıcı dosyalarının, oturum bilgilerinin veya Kasa parolasının herhangi bir üçüncü parti sunucuya gönderilmesi.
- Telegram hız limitlerini (`FLOOD_WAIT`) yok sayarak kullanıcı hesabının kısıtlama/ban riskine sokmak.
- Ana arayüzde teknik jargon (`MTProto`, `api_hash`, `StringSession`, `messageId` vb.) göstermek.

---

## 3. Kısıtlar ve Teknik Gerçekler

1. **Sıfır Sunucu Maliyeti:** Arka uç (backend) veya veritabanı sunucusu olmayacaktır.
2. **Telegram Uygulama Kimliği:** Son kullanıcıyı `my.telegram.org` adımından kurtarmak için uygulama sahibinin tek seferlik alacağı `VITE_TELEGRAM_API_ID` ve `VITE_TELEGRAM_API_HASH` değerleri derleme zamanında `.env` üzerinden tanımlanır. Geliştirme aşamasında bu değerler `.env.local` dosyasında tutulur; yapılandırılmamışsa açılışta net bir geliştirici kurulum ekranı gösterilir.
3. **Tarayıcı Ağ ve Bellek Sınırları:**
   - Tarayıcı doğrudan TCP soketi açamaz; MTProto bağlantısı Telegram'ın resmi WebSocket uç noktaları üzerinden (GramJS tarayıcı katmanı ile) kurulur.
   - **Büyük dosya indirme stratejisi *(bizim kararımız)*:** Masaüstü Chromium tarayıcılarda `showSaveFilePicker` ile doğrudan diske akış yazılır. Firefox ve Android Chrome'da Service Worker akış köprüsü (`Content-Disposition: attachment`) kullanılır. iOS Safari gibi Service Worker arka plan kısıtı veya bellek sınırı olan ortamlarda güvenli bellek eşiği üzerindeki tek parça/çok parçalı indirmelerde kullanıcıya net uyarı ve parça bazlı indirme seçeneği sunulur.
4. **Telegram Platform Limitleri:**
   - Eşzamanlı yükleme/indirme kuyruğu varsayılan olarak en fazla 2–3 aktif transfer ile sınırlandırılır; Telegram'dan dönen `FLOOD_WAIT_X` hatalarında kuyruk otomatik bekler ve kullanıcıya sade bir durum bilgisi gösterir.
   - Oturum verisi (`StringSession`) yalnızca kullanıcının kendi tarayıcısında (`IndexedDB` / `localStorage`) saklanır; çıkışta tamamen temizlenir.

---

## 4. Değerlendirilen Yaklaşımlar

| Yaklaşım | Açıklama | Artıları | Eksileri |
| --- | --- | --- | --- |
| **Yaklaşım A *(Seçilen)*** | Önce Web + Mobil (PWA), 2. Fazda Masaüstü Sanal Disk (`T:`) | İlk günden iOS/Android/PC'de kurulumsuz çalışır; sıfır sunucu maliyeti; Faz 2 ile ortak protokol | Gerçek `T:` sanal diski 2. fazda gelir |
| **Yaklaşım B** | Önce Masaüstü + Sanal Disk (`T:`), 2. Fazda Web/Mobil | Küçük SSD sorununa ilk günden doğrudan çözüm | Kurulum gerektirir; telefonda hemen çalışmaz |
| **Yaklaşım C** | Web/Mobil ve Masaüstü Sanal Diski aynı anda yapmak | Her şey tek seferde hedeflenir | İki ayrı ekosistem yüzünden teslimat çok uzar ve karmaşıklık artar |

**Seçim:** Kullanıcı onayıyla **Yaklaşım A** seçilmiştir.

---

## 5. Mimari ve Faz 2 Uyumlu Veri Protokolü

Faz 1, `TeleCloud Index v1` ve `TCV1` şifreleme protokollerinin **tek yetkili kaynağıdır (source of truth)**; Faz 2 masaüstü uygulaması bu şemaları birebir uygulayacaktır.

```mermaid
flowchart LR
    UI["Web / Mobil PWA\n(React + Tailwind)"] --> Sync["Senkronizasyon & Transfer Motoru\n(Kuyruk, Parçalama, TCV1 AES-256-GCM)"]
    Sync --> Cache["Yerel Önbellek\n(IndexedDB: İndeks + Thumbnail)"]
    Sync --> MTProto["GramJS (MTProto WebSocket)"]
    MTProto --> TG["Kullanıcının Telegram Hesabı\n(Özel Kanal: TeleCloud Drive)"]
```

### Depolama ve İndeks Yapısı (`TeleCloud Index v1`)
- **Kanal Keşfi:** Giriş sonrası kullanıcının diyalogları taranır; açıklaması (about) `telecloud:v1` işaretini içeren özel kanal bulunursa bağlanılır, yoksa otomatik oluşturulur.
- **Dosya Mesajları:** Her dosya (veya >1.9 GB dosyanın her parçası) kanala bir belge/medya mesajı olarak yüklenir.
  - Normal dosya caption formatı: `{"tc":1,"id":"...","pid":"root","name":"...","part":0,"total":1}`
  - Kasa (şifreli) dosya caption formatı (dosya adı sızmaz): `{"tc":1,"id":"...","vault":1,"part":0,"total":1}`
- **İndeks Dosyası:** Kanalın sabitlenmiş (pinned) mesajı `telecloud-index.json` dosyasını tutar. Her değişiklikte yerel `IndexedDB` anında güncellenir ve kısa bir gecikmeyle (debounce) güncel `telecloud-index.json` kanala yüklenip sabitlenir (eski indeks mesajı silinerek kanal temiz tutulur).
- **Kayıt Şeması (`telecloud-index.json`):**
  ```json
  {
    "version": 1,
    "updatedAt": 1767276000000,
    "deviceId": "web-xxxx",
    "vaultConfig": {
      "enabled": true,
      "salt": "base64...",
      "iterations": 310000,
      "canary": "base64-aes-gcm-encrypted-known-token"
    },
    "items": [
      {
        "id": "uuid",
        "type": "file",
        "name": "tatil.mp4",
        "parentId": "root",
        "size": 104857600,
        "mimeType": "video/mp4",
        "createdAt": 1767276000000,
        "updatedAt": 1767276000000,
        "trashedAt": null,
        "starred": false,
        "isVault": false,
        "encryptedMeta": null,
        "chunks": [
          { "messageId": 1234, "size": 104857600, "partIndex": 0 }
        ],
        "thumbnailMessageId": 1235
      }
    ],
    "tombstones": [
      { "id": "deleted-uuid", "deletedAt": 1767276000000 }
    ]
  }
  ```
  - **Kalıcı Silme ve Çoklu Cihaz Senkronizasyonu *(bizim kararımız)*:** Kalıcı olarak silinen öğeler `tombstones` listesine eklenir (30 gün sonra otomatik temizlenir). Cihazlar arası birleştirmede bir öğenin `tombstone.deletedAt` değeri, öğenin `updatedAt` değerinden yeniyse öğe yeniden diriltilmez.
  - **İndeks Kurtarma:** Sabitlenmiş indeks bozulursa Ayarlar → "İndeksi Kanaldan Yeniden Oluştur" seçeneği kanal mesajlarının caption verilerinden normal dosyaları ve Kasa dosyalarının varlığını kurtarır (Kasa dosyalarının içeriği `TCV1` başlığı sayesinde parolayla hâlâ çözülebilir).

### Kasa (Vault) Şifreleme Formatı (`TCV1`) *(bizim kararımız)*
- Hesap genelinde tek Kasa parolası vardır; `vaultConfig.canary` ile parola doğrulaması yapılır.
- Kasa içindeki öğelerin dosya adı, MIME tipi ve şifreli küçük resim bilgisi `encryptedMeta` alanında şifreli JSON olarak tutulur (düz metin indeks sızdırmaz).
- Dosya verisi tarayıcı belleğini şişirmemek için **çerçeveli (framed) `TCV1` konteyneri** ile şifrelenir:
  - **Başlık (Header):** Sihirli baytlar (`TCV1`) + dosya tuzu (16 bayt) + çerçeve boyutu (4 MB) + toplam çerçeve sayısı.
  - **Çerçeveler:** Her 4 MB'lık parça, dosya anahtarı ve çerçeve indeksinden türetilen benzersiz 12 baytlık nonce ile `AES-256-GCM` olarak şifrelenir.
  - Bu sayede çok GB'lık dosyalar bile tarayıcı belleğini doldurmadan şifrelenip çözülebilir ve Faz 2 masaüstü istemcisi aynı dosyaları doğrudan okuyabilir.
  - Faz 1'de şifreli videolar için atlamalı (seek) akış zorunlu değildir; çözülerek indirilir veya kısa videolar bellekte çözülüp oynatılır.

### Teknoloji Yığını *(bizim kararımız)*
- **Arayüz:** React 19, TypeScript, Vite, Tailwind CSS v4
- **Telegram İstemcisi:** GramJS (`telegram` npm paketi, tarayıcı WebSocket MTProto)
- **Yerel Önbellek:** IndexedDB (`idb`)
- **Şifreleme (Kasa):** Yerleşik Web Crypto API (PBKDF2-SHA256 + AES-256-GCM)
- **PWA:** `vite-plugin-pwa`
- **Barındırma:** Herhangi bir ücretsiz statik host (Cloudflare Pages / Vercel / GitHub Pages)

---

## 6. Uygulamacıya (Builder) Bırakılan Kararlar

- Proje klasör yapısı, bileşen ayrımı ve durum yönetimi (Zustand / Context)
- Görsel tasarım detayları, ikon seti, karanlık/aydınlık tema renk paleti ve mikro animasyonlar
- Video akışı için tarayıcı içi Service Worker range-request köprüsünün iç implementasyonu
- Mock Telegram adaptörüyle otomatik birim/entegrasyon testlerinin kurulması
- Hata mesajları ve kullanıcı bildirim metinlerinin son hali
