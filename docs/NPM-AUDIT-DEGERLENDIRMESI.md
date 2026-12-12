# `npm audit` bulgularının değerlendirmesi (08.12.2026, güncelleme 12.12.2026)

> **12.12.2026:** MongoDB sürücüsü için iki yeni uyarı yayımlanmıştı: [GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) (kritik, SRV adres denetimi) ve [GHSA-77w5-j825-v4qm](https://github.com/advisories/GHSA-77w5-j825-v4qm) (yüksek, zaman aşımında yanıt karışması). Canlı ortam Atlas’ın SRV adresini kullanacağı için ikisi de önemliydi. Mongoose 8.24’ten 9.13.4’e (sürücü 7.9.1) geçildi ve bütün testler yeniden çalıştırıldı. Uyarılar kalktı. Aşağıdaki 7 bulgu `exceljs` kaynaklıdır ve değerlendirmesi değişmedi.

Kapsam: arka uç (`backend/`), geliştirme bağımlılıkları dahil. Ön yüzde açık yok (`found 0 vulnerabilities`).

**Özet:** Arka uçta 7 bulgu var: 2 yüksek, 5 orta önemli. Hepsi tek bir doğrudan bağımlılıktan gelir: `exceljs@4.4.0`. Yeni eklenen `@google/genai@2.32.0` ve alt bağımlılıkları (`google-auth-library`, `protobufjs`, `ws`) **hiçbir bulgu üretmez**.

## Bulgular

| Paket (sürüm) | Önem | Uyarı | Nereden gelir |
| --- | --- | --- | --- |
| `unzipper` 0.10.14 | Yüksek | [GHSA-2756-j7rr-9464](https://github.com/advisories/GHSA-2756-j7rr-9464): “Zip Slip”. Bir ZIP diske açılırken yol denetimi atlatılabilir ve hedef klasörün dışına dosya yazılabilir. | `exceljs` → `unzipper` |
| `exceljs` 4.4.0 | Yüksek (dolaylı) | Kendi açığı yok; `unzipper` ve `archiver` yüzünden işaretlenir. | doğrudan bağımlılık |
| `glob` 7.2.3 | Orta | [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g): `root`/`cwd` yolunda süslü parantez varsa mutlak `ignore` deseni yok sayılır. | `archiver-utils`, `rimraf` |
| `archiver` 5.3.2, `archiver-utils`, `zip-stream`, `rimraf` | Orta (dolaylı) | `glob` yüzünden işaretlenir. | `exceljs` → `archiver`, `unzipper` → `fstream` → `rimraf` |

## SDS'te gerçek risk

Kaynak kodu incelendi:
- SDS'in `exceljs` kullanımı: `services/files/spreadsheetParser.ts`, `services/bologna/bolognaParser.ts`, `services/reports/reportRender.ts` ve iki örnek veri betiği.
- Okuma için yalnızca `workbook.xlsx.load(buffer)` çağrılır. Yazma için yalnızca `workbook.xlsx.writeBuffer()` çağrılır.
- `exceljs/lib/xlsx/xlsx.js` bu iki işlemde ZIP için **yalnızca `jszip`** kullanır. Her şey bellekte olur ve diske hiçbir şey açılmaz.
- `unzipper`, `exceljs` içinde yalnızca akış okuyucusunda (`stream/xlsx/workbook-reader.js`) kullanılır, o da `unzip.Parse()` ile; `Extract` hiç çağrılmaz. Zip Slip açığı ise `Extract` ile diske açmayı etkiler. SDS `ExcelJS.stream.xlsx.WorkbookReader` sınıfını hiç kullanmaz.
- `archiver` (ve onun üzerinden `glob`) yalnızca akış yazıcısında (`stream/xlsx/workbook-writer.js`) kullanılır. SDS `WorkbookWriter` sınıfını kullanmaz. Ayrıca `glob`'a hiçbir yerde kullanıcı girdisi verilmez.
- Yüklenen dosyalar bellekte işlenir, sunucu diskine ZIP olarak açılmaz.

**Sonuç:** Açıkların bulunduğu kod yolları SDS'te çalışmaz. Gerçek risk **düşük, ulaşılamaz** olarak değerlendirilir. Modüller `exceljs` yüklenirken belleğe alınır ama açıklı fonksiyonlar çağrılmaz.

## Neden düzeltilmedi

`npm audit fix --force` önerisi `exceljs`'i 1.7.0'a **düşürür**. Bu, raporlar ve dosya içe aktarma için kıran bir değişikliktir: 4.x'in sayı biçimleri, sayfa ayarları ve tablo stilleri gider. Teslim öncesi bu risk alınmadı.

İleride önerilen yol:
- `exceljs`'in `unzipper` ≥ 0.12.4 ve güncel `archiver` kullanan bir sürümü yayımlandığında yükseltmek ve rapor/içe aktarma testlerini (`test:phase4`, `test:final-qa`, `test:completion`) yeniden çalıştırmak, ya da
- `package.json` içinde `overrides` ile `unzipper`'ı güvenli sürüme zorlamak ve aynı testleri çalıştırmak. Bu ancak kitaplığın API'si uyumluysa yapılabilir; ayrıca denenmelidir.

SDS ileride `WorkbookReader`/`WorkbookWriter` (akış API'si) veya `unzipper.Extract` kullanmaya başlarsa bu değerlendirme geçersiz olur ve yükseltme zorunlu hâle gelir.
