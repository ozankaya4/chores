# Chores

Türkçe, çok kullanıcılı günlük iş takibi. Günlük ve aylık takvim, işe özel tekrar aralıkları ve sunucudan Web Push bildirimleri içerir.

## Telefonda kullanım

1. Siteyi açıp tarayıcı menüsünden ana ekrana ekleyin. [iPhone ve iPad'de bildirimler](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) için iOS veya iPadOS 16.4 ve üzeri gerekir.
2. Ana ekrandaki simgeden açın. İlk girişte geçici şifreyi değiştirin.
3. Zil simgesine dokunun, bildirimlere izin verin ve deneme bildirimi gönderin.
4. İşin adına dokunarak ayarlarını, sağındaki daireye dokunarak o günkü durumunu değiştirin. Artı düğmesi yeni bir iş ekler.

Her cihazın bildirim saat dilimi uygulama öne geldiğinde yenilenir. Sunucu her 30 saniyede bir kontrol yapar. Tekrar aralığını 0 yaparsanız yalnızca ilk bildirim gönderilir. Çıkış o cihazın aboneliğini de kaldırır. Tamamlama için internet bağlantısı gerekir.

## Gece hatırlatmaları

**Ayarlar → Gece yarısında bildirimleri durdur** başlangıçta açıktır. Bu ayar hesabınızdaki tüm cihazlar için geçerlidir. Her cihaz kendi yerel saatini kullanır.

Seçeneği kapatırsanız gün içinde başlamış hatırlatmalar, işi tamamlayana, atlayana veya aynı işin bir sonraki zamanı gelene kadar devam eder. Örneğin 23.57'de gelen bir bildirimin tekrar aralığı 10 dakikaysa sonraki bildirim 00.07'de gelir. Bildirime dokunduğunuzda işin ait olduğu tarih açılır.

## Günlük değişiklikler

Bugün veya Takvim ekranında tekrarlayan bir işe dokunun. **Sadece bu gün** seçiliyken saati, bildirim durumunu ve tekrar aralığını değiştirin. **Bu günü atla** seçili günün bildirimlerini durdurur ve işi o günün toplamından çıkarır. Atlanan işin yanındaki **Geri al** ile son ayarlarını geri getirebilirsiniz.

**Genel plana dön** seçili tarihin özel ayarlarını temizler. **Genel plan** sekmesi ve **Tüm işler** ekranı düzenli programı değiştirir. Tek güne özel ayarlar, iş o tarihte tekrarlanmaya devam ettiği sürece korunur.

## Hesap açma

Süper admin hesabıyla **Ayarlar → Kullanıcılar → Hesap aç** yolunu izleyin. Kullanıcı adını girin ve tek sefer gösterilen giriş bilgilerini kopyalayın. Kullanıcı kendi şifresini belirleyene kadar geçici şifreyi yenileyebilirsiniz. Yenileme önceki geçici şifreyi ve o hesaba ait oturumları iptal eder.

Yeni hesaplar boş bir listeyle başlar. Her kullanıcının görevleri, bildirimleri ve takvimi kendisine aittir. Kullanıcılar ekranında yalnızca kullanıcı adı ve ilk giriş durumu listelenir.

## Yerel kurulum

Node.js 24.14+ ile çalışır. İlk açılışta en az 12 karakterli bir başlangıç şifresi gerekir.

```sh
npm ci
npm run build
INITIAL_PASSWORD="$(openssl rand -base64 18)"
printf '%s\n' "$INITIAL_PASSWORD"
INITIAL_PASSWORD="$INITIAL_PASSWORD" npm start
```

http://localhost:3000 üzerinde süper admin kullanıcı adı `ozan`. Sonraki açılışlarda `npm start` yeterlidir. SQLite veritabanı, oturumlar ve VAPID anahtarları `data/chores.sqlite` içinde saklanır. Bu dosyayı gizli tutun ve SQLite uyumlu bir yöntemle yedekleyin.

## Test

```sh
npm test
npm run build
npx playwright install chromium --only-shell
npm run smoke
```

Tarayıcı testi geçici bir bellekte çalışan veritabanı kullanır. Bildirim testlerinde Web Push isteği imzalanır ve şifrelenir. Dış dağıtım servisine istek gönderilmez.

## Yayın

GitHub Actions her pull request'te ve `main` güncellemesinde testleri çalıştırır. Başarılı `main` sürümü kısıtlı bir SSH komutuyla yayımlanır. Aynı iş akışı Actions üzerinden elle de çalıştırılabilir.

Sunucuda `ops/deploy.sh` ayrı kurulur. Yalnızca GitHub'daki güncel `main` commit'ini kabul eder. Yeni imaj hazır olana kadar çalışan uygulama korunur. Sağlık kontrolü başarısız olursa önceki imaj yeniden başlatılır. Veriler konteynerin dışında `/opt/chores/data` altında kalır. Nginx için örnek yapılandırma `ops/nginx.conf` dosyasındadır.
