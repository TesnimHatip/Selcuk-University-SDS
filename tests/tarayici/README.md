# Tarayıcı testleri

Çalışan uygulamayı gerçek tıklama ve dosya yüklemeyle dener. Microsoft Edge veya Chrome (`TARAYICI=chrome`) gerekir. Yalnızca yerelde ve adı `_test` ile biten veritabanıyla kullanın.

```bash
cd tests/tarayici
npm install --no-save playwright-core
```

**Rol akışları** (73 denetim; kılavuz ekran görüntüleri `out/` klasörüne, öğrenci adları “Örnek Öğrenci” ile değiştirilerek yazılır):

1. `backend` içinde veritabanını hazırlayın ve sunucuyu açın: `MONGODB_URI=.../sds_tarayici_test npm run seed -- --force`, ardından aynı adresle `PORT=5001 node dist/server.js` (ön yüz için `WEB_DIR=../frontend/dist`).
2. Örnek senaryoyu yükleyin; son satırındaki kimlikleri dosyaya yazın: `API_URL=http://localhost:5001/api SCENARIO_DB=sds_tarayici_test npm run -s scenario | tail -1 > ../tests/tarayici/ids.json`
3. `APP=http://localhost:5001 node akislar.mjs`

**Çalışma alanları ve herkese açık sayfalar** (42 denetim): rol akışlarıyla aynı hazırlıktan sonra `APP=http://localhost:5001 node calisma-alanlari.mjs`. Ders veren sentetik bir Dekanlık hesabını arayüzdeki gibi API ile açar (hesabı Dekanlık açar, BIL207 dersini Bölüm Başkanlığı atar), “Dekanlık Yönetimi | Öğretim Elemanı” ve “Bölüm Yönetimi | Öğretim Elemanı” geçişini, başka derslerin sınav ve notlarına doğrudan adres ve API ile erişilemediğini, ders ataması olmayan Dekanlık hesabını ve giriş yapmadan açılan sayfaları üç ekran boyutunda dener.

**Boş kurulum** (19 denetim): `npm run setup:production` ile kurulan boş bir veritabanı ve üretim kipindeki sunucu için `APP=<adres> node bos-kurulum.mjs <ilk-giriş-bilgileri dosyası>`.
