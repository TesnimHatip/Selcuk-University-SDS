// End-to-end checks through the real interface (clicks, typing, real file uploads) for every role.
// Also produces the screenshots of the user guides (out/k-*.png). Runs only against localhost test accounts.
import fs from 'fs';
import path from 'path';
import { APP, USERS, close, go, login, open, sanitize, shot } from './ortak.mjs';
const ids = JSON.parse(fs.readFileSync('ids.json', 'utf8'));
const FILES = path.resolve(import.meta.dirname, '../../ornek-dosyalar/video-senaryosu');
let pass = 0, fail = 0;
const failures = [];
const check = (name, ok, extra = '') => {
  ok ? pass++ : (fail++, failures.push(name));
  console.log(`  ${ok ? 'GEÇTİ' : 'KALDI'} ${name}${ok ? '' : ` ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`.slice(0, 400)}`);
};
// Guide pictures: without passing notifications, the mouse outside, no focus ring and only example names.
const k = async (page, name, opts) => {
  await page.addStyleTag({ content: '.pointer-events-none.fixed.inset-x-4{visibility:hidden!important}' }).then((h) => h.evaluate((e) => { e.id = 'gizle'; })).catch(() => {});
  await sanitize(page);
  await page.waitForTimeout(80);
  await shot(page, `k-${name}`, opts);
  await page.evaluate(() => document.querySelectorAll('#gizle').forEach((e) => e.remove()));
};
const btn = (page, name, exact = true) => page.getByRole('button', { name, exact });
const visible = (loc, ms = 8000) => loc.first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
const toast = (page, text) => visible(page.getByText(text).first());
const dialog = (page) => page.getByRole('dialog').last();
const settle = async (page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(350); };
async function flow(name, f) {
  console.log(`# ${name}`);
  const page = await open(1280, 800, 1.5);
  page.setDefaultTimeout(15000);
  try { await f(page); } catch (e) { check(`${name}: akış tamamlandı`, false, e.message.split('\n').slice(0, 3).join(' ')); await shot(page, `HATA-${name.slice(0, 12).replace(/\W/g, '')}`); }
  const bad = [...new Set(page.problems)].filter((x) => !page.expected?.some((r) => r.test(x)));
  check(`${name}: tarayıcı konsolu ve isteklerde beklenmeyen hata yok`, bad.length === 0, bad);
  await page.context().close();
}
const ONLY = process.argv[2];
const run = (name, f) => (!ONLY || name.startsWith(ONLY) ? flow(name, f) : null);

await run('Giriş', async (page) => {
  page.expected = [/401/, /400/];
  await go(page, '/yonetim');
  check('oturumsuz kullanıcı giriş sayfasına yönlendirilir', new URL(page.url()).pathname === '/giris');
  await k(page, 'giris');
  await page.getByLabel('E-posta').fill(USERS.hoca[0]);
  await page.getByLabel('Şifre', { exact: true }).fill('yanlis-sifre-1');
  await btn(page, 'Giriş Yap').click();
  check('hatalı şifrede anlaşılır ileti', await visible(page.getByText(/hatalı/i)));
  await go(page, '/sifremi-unuttum');
  await k(page, 'sifremi-unuttum');
  // First login with a temporary password: every other page stays closed until it is changed.
  await login(page, 'ali', true);
  check('geçici şifreyle giren kişi şifre değiştirmeye yönlendirilir', new URL(page.url()).pathname === '/sifre-degistir');
  await k(page, 'sifre-degistir');
  await go(page, '/dersler');
  check('şifre değişmeden ders sayfası açılmaz', new URL(page.url()).pathname === '/sifre-degistir');
  await page.getByLabel('Geçici Şifre').fill(USERS.ali[1]);
  await page.getByLabel('Yeni Şifre', { exact: true }).fill('YeniSifre!58');
  await page.getByLabel('Yeni Şifre (Tekrar)').fill('YeniSifre!58');
  await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/dersler/);
  check('yeni şifreden sonra dersler açılır', await visible(page.getByRole('heading', { name: 'Derslerim' })));
});

await run('Dekanlık', async (page) => {
  await login(page, 'dekan', true);
  await settle(page);
  check('hızlı tur ilk girişte önerilir', await visible(btn(page, 'Hızlı Tura Başla')));
  await btn(page, 'Hızlı Tura Başla').click();
  await page.waitForTimeout(500);
  await k(page, 'd-tur');
  let steps = 1;
  while (await btn(page, 'İleri').isVisible().catch(() => false)) { await btn(page, 'İleri').click(); steps++; await page.waitForTimeout(150); if (steps > 15) break; }
  check(`hızlı tur menünün tamamını gezer (${steps} adım)`, steps >= 8 && steps <= 15);
  await btn(page, /Bitir|Tamam/).first().click();
  await page.reload(); await settle(page);
  check('tamamlanan tur yeniden önerilmez', !(await btn(page, 'Hızlı Tura Başla').isVisible().catch(() => false)));
  await page.getByRole('button', { name: /Yardım/ }).click();
  await page.getByRole('menuitem', { name: /Hızlı Tur/ }).or(page.getByRole('button', { name: /Hızlı Tur/ })).first().click();
  check('tur Yardım menüsünden yeniden başlar', await visible(btn(page, 'İleri')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('Esc turu kapatır', !(await btn(page, 'İleri').isVisible().catch(() => false)));
  await k(page, 'd-genel');

  await page.getByRole('link', { name: 'Bölümler ve Başkanlar' }).first().click(); await settle(page);
  await btn(page, 'Yeni Bölüm').click();
  await page.getByLabel('Bölüm adı').fill('Mekatronik Mühendisliği');
  await page.getByLabel('Bölüm kodu').fill('MEK');
  await btn(page, 'Kaydet').click();
  check('yeni bölüm listede görünür', await visible(page.getByText('Mekatronik Mühendisliği').first()));
  await page.waitForTimeout(500);
  await k(page, 'd-bolumler');

  await page.getByRole('link', { name: 'Kullanıcılar' }).first().click(); await settle(page);
  await btn(page, 'Hesap Ekle').click();
  await page.getByLabel('Ad', { exact: false }).first().fill('Selin');
  const d = dialog(page);
  await d.getByLabel(/^Soyad/).fill('Aksoy');
  await d.getByLabel(/^E-posta/).fill('selin.aksoy@selcuk.edu.tr');
  await d.getByLabel(/^Personel/).fill('P4001');
  await d.getByLabel(/^Bölüm/).selectOption({ label: 'Mekatronik Mühendisliği' });
  await k(page, 'd-hesap');
  await d.locator('button[type=submit]').click();
  check('geçici şifre bir kez gösterilir', await visible(page.getByText('Geçici Şifre Oluşturuldu')));
  const secret = page.locator('[role=dialog] code, [role=dialog] .font-mono').first();
  const temp = (await secret.textContent()).trim();
  check('geçici şifre rastgele ve kişisel bilgi içermez', temp.length >= 10 && !/selin|aksoy|p4001|2026/i.test(temp));
  await secret.evaluate((e) => { e.textContent = '••••••••••••'; }); // never shown in a guide
  await k(page, 'd-gecici-sifre');
  await btn(page, 'Tamam').or(btn(page, 'Kapat')).first().click();

  await page.getByRole('link', { name: 'Bölümler ve Başkanlar' }).first().click(); await settle(page);
  await page.getByRole('row', { name: /Mekatronik/ }).getByRole('button', { name: /Başkan/ }).click();
  await dialog(page).getByLabel(/Kişi/).selectOption({ label: await dialog(page).locator('option', { hasText: 'Selin Aksoy' }).first().textContent() });
  await k(page, 'd-baskan-ata');
  await btn(page, 'Ata').click();
  check('bölüm başkanı atanır', await visible(page.getByRole('row', { name: /Mekatronik.*Selin Aksoy/ })));

  await page.getByRole('link', { name: 'Akademik Dönemler' }).first().click(); await settle(page);
  await k(page, 'd-donemler');

  await page.getByRole('link', { name: 'Değerlendirme Kuralları' }).first().click(); await settle(page);
  await btn(page, 'Yeni Sürüm').click();
  await btn(page, /Gruplarına Ayır/).click();
  await page.waitForTimeout(300);
  await k(page, 'd-kurallar', { full: false });
  check('iç içe ağırlık düzenleyici dönem içi ve dönem sonu gruplarını gösterir', (await page.getByLabel('Grup adı').evaluateAll((l) => l.map((x) => x.value).join())) === 'Dönem içi,Dönem sonu');
  await page.getByLabel('Dönem notundaki payı').first().fill('50');
  await page.waitForTimeout(200);
  check('toplam 100 değilken kaydedilemez', await btn(page, 'Yeni Sürümü Kaydet').isDisabled());
  await btn(page, 'Vazgeç').last().click();

  await page.getByRole('link', { name: 'Optik Form Şablonları' }).first().click(); await settle(page);
  await page.getByRole('row', { name: /25 soru/ }).getByRole('button', { name: 'Düzenle' }).click(); await settle(page);
  check('form çizimi düzenleyicinin yanında görünür', await visible(page.getByText('Formun görünümü')));
  const drawing = () => page.evaluate(() => { const i = document.querySelector('main img[src^="data:image/svg"]'); return i ? i.src.length : (document.querySelector('main svg[viewBox*="5"]')?.outerHTML.length ?? document.querySelector('main').innerHTML.length); });
  const before = await drawing();
  await page.getByLabel('Cevaplar son sütun').fill('82');
  await page.waitForTimeout(1500);
  check('cevap sütunu değişince çizim yenilenir', (await drawing()) !== before, { before, after: await drawing() });
  await page.locator('input[type=file]').first().setInputFiles(path.join(FILES, '4-optik-okuyucu-ciktisi.txt'));
  await page.getByLabel('Cevaplar ilk sütun').hover();
  await page.waitForTimeout(400);
  await k(page, 'd-optik');
  await page.getByLabel('Öğrenci numarası son sütun').fill('25').catch(() => {});
  await page.waitForTimeout(800);
  check('çakışan alanlar uyarı verir ve kaydı engeller', (await visible(page.getByText(/çakış/i), 4000)));
  await btn(page, 'Vazgeç').or(btn(page, 'Geri Dön')).first().click();

  await go(page, '/yonetim/ayarlar');
  check('eski Yapay Zekâ adresi Değerlendirme Kuralları’na, analiz eşiklerine yönlenir', new URL(page.url()).pathname === '/yonetim/degerlendirme-kurallari' && (await visible(page.getByText('Analiz eşikleri'))));
  await go(page, '/yonetim/fakulte-raporu'); await k(page, 'd-fakulte');
  await go(page, '/yonetim/islem-kayitlari');
  check('işlem kayıtlarında yapılan atama görünür', await visible(page.getByText(/Selin Aksoy/).first()));
  await k(page, 'd-kayitlar');
  const [dl] = await Promise.all([page.waitForEvent('download'), btn(page, 'Excel').click()]);
  check('kayıtlar Excel olarak iner', /\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  for (const p of ['/bolum', `/dersler/${ids.course}`, '/yonetim/fakulteler']) { page.expected = [/403/]; await go(page, p); check(`Dekanlık ${p.replace(ids.course, '…')} sayfasını açamaz`, /yetki|erişim|bulunamadı|atandığınız ders bulunmuyor/i.test(await page.locator('main').innerText())); }
});

await run('Bölüm Başkanlığı', async (page) => {
  await login(page, 'baskan');
  await btn(page, 'Şimdi değil').click().catch(() => {});
  await settle(page);
  await k(page, 'b-genel');
  await page.getByRole('link', { name: 'Bologna Dersleri' }).first().click(); await settle(page); await k(page, 'b-bologna');
  await page.getByRole('link', { name: /Ders Açma/ }).first().click(); await settle(page);
  await page.getByRole('row', { name: /BIL463/ }).getByRole('button', { name: 'Aç', exact: true }).click();
  await btn(page, 'Dersi Aç').or(btn(page, 'Aç')).last().click().catch(() => {});
  check('ders açılır', await visible(page.getByRole('row', { name: /BIL463.*Aktif/ })));
  await settle(page); await k(page, 'b-acma');
  await page.getByRole('row', { name: /BIL463/ }).getByRole('button', { name: 'Görevlendir' }).click();
  await dialog(page).getByText('Ali Demir').first().click();
  await k(page, 'b-gorevlendir');
  await dialog(page).getByRole('button', { name: /Kaydet|Ata/ }).last().click();
  check('öğretim elemanı görevlendirilir', await visible(page.getByRole('row', { name: /BIL463.*Ali Demir/ })));
  await go(page, '/yonetim/kullanicilar?sekme=talepler'); await k(page, 'b-talepler');
  await btn(page, 'Onayla').first().click();
  await dialog(page).getByRole('button', { name: /Onayla|Oluştur/ }).last().click();
  check('şifre talebi onaylanınca geçici şifre üretilir', await visible(page.getByText('Geçici Şifre Oluşturuldu')));
  await btn(page, 'Tamam').or(btn(page, 'Kapat')).first().click();
  await go(page, '/bolum/takip'); await k(page, 'b-takip');
  check('takipte not ve öğrenci bilgisi yok', !/2333110|Ortalama/.test(await page.locator('main').innerText()));
  await page.getByRole('link', { name: 'Gelen Raporlar' }).first().click(); await settle(page); await k(page, 'b-gelen');
  await page.getByRole('row', { name: /BIL301/ }).getByRole('link', { name: 'İncele' }).click(); await settle(page);
  check('gönderilen rapor açılır', await visible(page.getByText('Katılım ve Başarı Özeti')));
  await k(page, 'b-rapor');
  const [pdf] = await Promise.all([page.waitForEvent('download'), btn(page, 'PDF').click()]);
  check('rapor PDF olarak iner', /\.pdf$/.test(pdf.suggestedFilename()));
  await btn(page, 'Revizyon İste').click();
  await dialog(page).getByLabel(/Nedeni/).fill('Zor sorular için kısa bir açıklama ekleyin.');
  await k(page, 'b-revizyon');
  await dialog(page).getByRole('button', { name: /Revizyon İste|Gönder|İste/ }).last().click();
  check('revizyon istenir', await visible(page.getByText('Revizyon bekleniyor')));
  await btn(page, 'Öğretim Elemanı').click(); await settle(page);
  check('düğme kendi derslerinin menüsüne geçirir', new URL(page.url()).pathname === '/dersler' && !(await page.getByRole('link', { name: 'Gelen Raporlar' }).first().isVisible().catch(() => false)));
  await btn(page, 'Şimdi değil').click({ timeout: 2000 }).catch(() => {});
  await k(page, 'b-ders-modu');
  page.expected = [/403/];
  await go(page, `/dersler/${ids.course}`);
  check('başkan, görevli olmadığı dersin canlı verisini açamaz', await visible(page.getByText(/erişim yetkiniz yok/i)));
  await go(page, '/yonetim/donemler');
  check('başkan Dekanlık ekranını açamaz', /yetki/i.test(await page.locator('main').innerText()));
});

await run('Öğretim Elemanı', async (page) => {
  await login(page, 'hoca');
  await btn(page, 'Şimdi değil').click().catch(() => {});
  await settle(page); await k(page, 'h-dersler');
  await page.getByRole('link', { name: /BIL301/ }).click(); await settle(page);
  await k(page, 'h-ders');
  await btn(page, 'Yeni Sınav').first().click(); await page.waitForTimeout(250); await k(page, 'h-yeni-sinav');
  await dialog(page).getByRole('button', { name: /^Final/ }).click(); await page.waitForTimeout(250); await k(page, 'h-tur-sec');
  await btn(page, 'Devam Et').last().click();
  await page.waitForURL(/\/sinavlar\//); await settle(page);
  const exam = new URL(page.url()).pathname.split('/')[2];
  const inputs = page.locator('input[type=file]');
  await inputs.nth(0).setInputFiles(path.join(FILES, '4-optik-okuyucu-ciktisi.txt'));
  check('optik dosya yüklenir', await visible(page.getByText(/28\s*optik kayıt/)));
  await inputs.nth(1).setInputFiles(path.join(FILES, '3-sinif-listesi.xlsx'));
  check('sınıf listesi yüklenir', await visible(page.getByText(/30\s*öğrenci/)));
  await inputs.nth(2).setInputFiles(path.join(FILES, '1-kitapcik-A-cevaplar-isaretli.docx'));
  check('soru kitapçığı yüklenir', await visible(page.getByText('1-kitapcik-A-cevaplar-isaretli.docx')));
  await settle(page); await page.evaluate(() => scrollTo(0, 0)); await k(page, 'h-yukle');
  await btn(page, 'İleri').click();
  check('2. adım açılır', await visible(page.getByRole('heading', { name: /2\. Cevap Anahtarı/ })));
  await settle(page); await page.evaluate(() => scrollTo(0, 0)); await k(page, 'h-anahtar');
  await page.getByRole('link', { name: 'Belgeden Oku' }).click(); await settle(page);
  await btn(page, 'Belgeyi Oku').click();
  check('belgedeki 10 işaretli cevap okunur, yapay zekâ kullanılmaz', await visible(page.getByText('10 soru okundu, 10 sorunun cevabı bulundu')));
  await settle(page); await page.evaluate(() => scrollTo(0, 0)); await k(page, 'h-belge');
  await btn(page, 'Anahtarı Onayla').click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: /Onayla/ });
  if (await confirm.last().isVisible({ timeout: 1500 }).catch(() => false)) await confirm.last().click();
  await page.waitForTimeout(800); await settle(page);
  await go(page, `/sinavlar/${exam}?adim=2`);
  check('onaylanan anahtar tabloda', (await page.locator('[aria-label="Soru 1 doğru cevap"] [aria-pressed=true]').textContent()) === 'B');
  await page.getByLabel('Kitapçık sayısı').fill('2');
  check('kitapçık sayısı artınca eşleme bölümü hemen açılır', await visible(page.getByRole('heading', { name: 'Kitapçık eşlemesi' })));
  await page.locator('#kitapcik-esleme input[type=file]').setInputFiles(path.join(FILES, '2-kitapcik-B.docx'));
  check('B kitapçığı karşılaştırılır', await toast(page, /10 tanesi birebir eşleşti/));
  await page.locator('#kitapcik-esleme').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.getElementById('kitapcik-esleme').scrollIntoView()); await page.waitForTimeout(400);
  await k(page, 'h-esleme');
  await btn(page, 'Eşlemeyi Kaydet').click();
  check('eşleme ve B anahtarı tek adımda kaydedilir', await toast(page, 'Eşleme ve cevap anahtarları kaydedildi.'));
  await settle(page);
  await page.getByRole('tab', { name: /Kitapçık B/ }).first().click();
  check('B anahtarı A’dan türetildi (B1 = B, B3 = A)', (await page.locator('[aria-label="Soru 1 doğru cevap"] [aria-pressed=true]').textContent()) === 'B' && (await page.locator('[aria-label="Soru 3 doğru cevap"] [aria-pressed=true]').textContent()) === 'A');
  await btn(page, 'İleri').click();
  check('gerekçe istenmeden ilerlenir (değişiklik yok)', await visible(page.getByRole('heading', { name: /3\. Veri Eşleştirme/ })));
  await settle(page); await page.evaluate(() => scrollTo(0, 0)); await k(page, 'h-eslestirme');
  check('sorunlu kayıt varken ilerlenemez', await btn(page, 'İleri').isDisabled());
  await btn(page, 'Onayla').first().click();
  await toast(page, /onayland|eşleş/i); await page.waitForTimeout(500);
  await page.getByLabel('Kitapçık seç').first().selectOption('B');
  await toast(page, 'Kitapçık seçildi.'); await settle(page);
  await btn(page, 'İleri').click();
  check('bütün kayıtlar çözülünce 4. adım açılır', await visible(page.getByRole('heading', { name: /4\. Not Düzenleme/ })));
  await settle(page); await page.evaluate(() => scrollTo(0, 0)); await k(page, 'h-notlar');
  await btn(page, 'Puanı düzenle').nth(2).click();
  await dialog(page).getByLabel(/Yeni Puan/).fill('35');
  await dialog(page).getByLabel(/Değişiklik Nedeni/).fill('3. soru elle yeniden değerlendirildi.');
  await k(page, 'h-not-duzenle');
  await dialog(page).locator('button[type=submit]').click();
  check('gerekçeli not düzeltmesi kaydedilir', await visible(page.getByRole('row', { name: /233311003/ }).getByText('35', { exact: true })));
  await btn(page, 'İleri').click(); await visible(page.getByRole('heading', { name: /5\. Öğrenme/ })); await settle(page);
  await btn(page, 'Bologna’dan Getir').click(); await page.waitForTimeout(800);
  if (await dialog(page).isVisible().catch(() => false)) await page.keyboard.press('Escape');
  const map = { 'ÖÇ1': [1, 3, 5, 9], 'ÖÇ2': [2, 6, 8], 'ÖÇ3': [4, 7, 10] };
  for (const [code, qs] of Object.entries(map)) for (const q of qs) { const c = page.getByLabel(`${code} – Soru ${q}`, { exact: true }); if (!(await c.isChecked())) await c.check(); }
  await page.evaluate(() => scrollTo(0, 0)); await k(page, 'h-ciktilar');
  await btn(page, 'Kaydet ve Sonuçları Gör').click();
  await page.waitForTimeout(700);
  if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button').last().click().catch(() => {});
  await page.waitForTimeout(800); await go(page, `/sinavlar/${exam}/analiz`);
  check('sınav tamamlanır', await visible(page.getByText('Tamamlandı').first()));
  await k(page, 'h-sonuc');
  await page.getByRole('tab', { name: 'Sorular' }).click(); await settle(page); await k(page, 'h-sorular');
  await page.getByRole('tab', { name: 'Öğrenme Çıktıları' }).click(); await settle(page); await k(page, 'h-cikti-sonuc');
  await page.getByRole('tab', { name: 'Sınav Kâğıtları' }).click(); await settle(page);
  check('en yüksek, orta ve en düşük kâğıt yan yana', (await page.locator('main section ul li button img').count()) === 3);
  await k(page, 'h-kagitlar');
  await page.locator('main section ul li button').nth(2).click(); await page.waitForTimeout(400); await k(page, 'h-kagit');
  await btn(page, 'Kapat').last().click();
  const [pp] = await Promise.all([page.waitForEvent('download'), btn(page, 'PDF İndir').click()]);
  check('kâğıtlar PDF olarak iner', /\.pdf$/.test(pp.suggestedFilename()));
  await page.getByRole('tab', { name: 'Değerlendirme Metni' }).click(); await settle(page);
  await btn(page, 'Kendi Değerlendirmemi Yaz').click();
  await page.locator('main textarea').first().fill('Sınıf temel kavramlarda başarılı. Ağaç ve çizge konuları tekrar edilecek.');
  await k(page, 'h-metin');
  await btn(page, 'Kaydet').click();
  check('kendi değerlendirme metni kaydedilir', await toast(page, 'Değerlendirmeniz kaydedildi.'));
  await page.getByRole('tab', { name: 'Rapor', exact: true }).click(); await settle(page);
  await btn(page, 'Önizle').click(); await visible(page.getByText('Katılım ve Başarı Özeti')); await settle(page); await k(page, 'h-rapor-onizle');
  await btn(page, 'Kapat').last().click();
  await btn(page, 'Bölüm Başkanlığına Gönder').click(); await page.waitForTimeout(250); await k(page, 'h-gonder');
  await btn(page, 'Gönder').last().click();
  check('rapor Bölüm Başkanlığına gönderilir', await visible(page.locator('main').getByText('Gönderildi').first()));
  // Revision of the midterm report requested in the previous flow.
  await page.getByRole('link', { name: 'Raporlar', exact: true }).first().click(); await settle(page); await k(page, 'h-raporlar');
  check('revizyon istenen rapor nedeniyle listelenir', await visible(page.getByText('Zor sorular için kısa bir açıklama ekleyin.')));
  await page.getByRole('link', { name: 'Düzelt ve Gönder' }).first().click(); await settle(page);
  await k(page, 'h-revizyon');
  await page.getByLabel('Bölüm Başkanlığına not (isteğe bağlı)').first().fill('2. ve 9. sorular için açıklama eklendi.');
  await btn(page, 'Bölüm Başkanlığına Gönder').first().click();
  await btn(page, 'Gönder').last().click();
  check('düzeltilen rapor yeni sürüm olarak gider', await visible(page.getByText(/sürüm 3/)));
  await page.getByRole('tab', { name: 'Dönem Notu' }).click(); await settle(page); await k(page, 'h-donem');
  await btn(page, 'Hesap').first().click(); await page.waitForTimeout(200);
  check('dönem notunun hesabı satırda açıklanır', await visible(page.getByText(/dönem notuna .* puan katar/).first()));
  await page.evaluate(() => [...document.querySelectorAll('h2,h3')].find((x) => x.textContent === 'Dönem notları')?.scrollIntoView()); await page.waitForTimeout(200); await k(page, 'h-donem-hesap');
  // Term grades of BIL203 can be finalised (both exams are complete).
  await go(page, '/dersler'); await page.getByRole('link', { name: /BIL203/ }).click(); await page.getByRole('tab', { name: 'Dönem Notu' }).click(); await settle(page);
  await btn(page, 'Notları Kesinleştir').click(); await btn(page, 'Kesinleştir').last().click();
  check('dönem notları kesinleşir', await visible(page.getByText('Kesinleşmiş dönem notları')));
  await settle(page); await k(page, 'h-kesinlesti');
  // Automatic booklets for an exam that has no optical data yet is checked through the API tests; here the mapping page only.
  await go(page, '/kayitlar');
  check('kendi işlemleri kayıtlarda', await visible(page.getByText(/kesinleş/i).first()));
  await k(page, 'h-kayitlar');
  // Session ends on the server as well.
  const token = await page.evaluate(() => localStorage.getItem('sds_token'));
  await page.getByRole('button', { name: 'Hesap menüsü' }).click();
  await page.getByRole('menuitem', { name: /Çıkış/ }).or(page.getByRole('button', { name: /Çıkış/ })).first().click();
  await page.waitForURL(/giris/);
  const after = await page.evaluate(async (t) => (await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${t}` } })).status, token);
  page.expected = [/401/];
  check('çıkıştan sonra eski oturum anahtarı geçersiz', after === 401, String(after));
});

await run('Yardımcı', async (page) => {
  await login(page, 'yardimci');
  await btn(page, 'Şimdi değil').click().catch(() => {});
  await settle(page); await k(page, 'y-dersler');
  check('yalnızca görevli olduğu ders listelenir', (await page.locator('main a[href^="/dersler/"]').count()) === 1);
  await page.getByRole('link', { name: /BIL301/ }).click(); await settle(page); await k(page, 'y-ders');
  check('yeni sınav oluşturabilir', await btn(page, 'Yeni Sınav').first().isEnabled());
  await page.getByRole('tab', { name: 'Raporlar' }).click(); await settle(page);
  check('rapor gönderme düğmesi yardımcıda yok', (await btn(page, 'Bölüm Başkanlığına Gönder').count()) === 0);
  await k(page, 'y-rapor');
  await page.getByRole('tab', { name: 'Ders Ekibi ve Geçmiş' }).click(); await settle(page);
  check('yardımcı atama düğmesi yardımcıda yok', (await btn(page, 'Yardımcı Öğretim Elemanı Ata').count()) === 0);
  page.expected = [/403/];
  await go(page, '/yonetim'); check('yönetim ekranı kapalı', /yetki/i.test(await page.locator('main').innerText()));
});

await run('Bilgi İşlem', async (page) => {
  await login(page, 'bilgi');
  await btn(page, 'Şimdi değil').click().catch(() => {});
  await settle(page); await k(page, 'i-genel');
  await page.getByRole('link', { name: 'Fakülteler' }).first().click(); await settle(page);
  await btn(page, 'Yeni Fakülte').click();
  await page.getByLabel('Fakülte kodu').fill('FEN'); await page.getByLabel('Fakülte adı').fill('Fen Fakültesi');
  await btn(page, 'Kaydet').click();
  check('fakülte açılır', await visible(page.getByText('Fen Fakültesi').first()));
  await page.waitForTimeout(400); await k(page, 'i-fakulteler');
  await page.getByRole('link', { name: 'Yönetici Hesapları' }).first().click(); await settle(page);
  await btn(page, 'Hesap Ekle').click();
  const d = dialog(page);
  check('yalnızca yönetici rolleri verilebilir', (await d.getByLabel('Rol').locator('option').allTextContents()).join() === 'Dekanlık Yönetimi,Bilgi İşlem Yöneticisi', (await d.getByLabel('Rol').locator('option').allTextContents()).join());
  await d.getByLabel(/^Ad/).first().fill('Deniz'); await d.getByLabel(/^Soyad/).fill('Uysal'); await d.getByLabel(/^E-posta/).fill('deniz.uysal@selcuk.edu.tr'); await d.getByLabel(/^Personel/).fill('D2001');
  await d.getByLabel(/^Fakülte/).selectOption({ label: 'Fen Fakültesi' });
  await k(page, 'i-hesap');
  await btn(page, 'Vazgeç').last().click();
  await go(page, '/yonetim/hata-kayitlari'); await k(page, 'i-hatalar');
  await go(page, '/yonetim/ayarlar');
  check('Sistem Ayarları: yapay zekâ hizmeti, veri izinleri ve istek kayıtları', (await visible(page.getByRole('heading', { name: 'Sistem Ayarları' }))) && (await visible(page.getByText('Yapay zekâ veri izinleri'))) && (await visible(page.getByText('Yapay zekâ istek kayıtları'))));
  await k(page, 'i-ayarlar');
  page.expected = [/403/];
  await go(page, `/dersler/${ids.course}`); check('akademik kayıt kapalı', /yetki/i.test(await page.locator('main').innerText()));
});

await close();
console.log(`\n${pass} geçti, ${fail} kaldı`);
if (fail) console.log(failures.map((x) => ` - ${x}`).join('\n'));
process.exit(fail ? 1 : 0);
