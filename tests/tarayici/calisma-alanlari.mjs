// Work-mode switch ("Dekanlık Yönetimi | Öğretim Elemanı", "Bölüm Yönetimi | Öğretim Elemanı"), teaching access,
// the simplified menus and the public pages, checked in a real browser. Needs the example scenario (see README) and ids.json.
// A synthetic dean who teaches one course is added through the API exactly as in the interface: the Dekanlık
// opens the account, the department head assigns a course. Only for "_test" databases with test passwords.
import fs from 'fs';
import path from 'path';
import { APP, USERS, close, go, login, open, overflow, shot } from './ortak.mjs';
const ids = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'ids.json'), 'utf8'));
USERS.derya = ['derya.yalcin@selcuk.edu.tr', 'Dekan2026!'];
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? 'GEÇTİ' : 'KALDI'} ${name}${!ok && extra ? ` ${extra}`.slice(0, 300) : ''}`); };
const text = (p) => p.locator('main').innerText();
const switchState = (p) => p.locator('[role=group][aria-label="Çalışma modu"]').first().evaluate((g) => [...g.querySelectorAll('button')].map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`).join('|')).catch(() => null);
const navLabels = (p) => p.locator('nav[aria-label="Ana menü"]').first().evaluate((n) => [...n.querySelectorAll('a')].map((a) => a.textContent.trim())).catch(() => []);
const statuses = (p, urls) => p.evaluate((list) => Promise.all(list.map((u) => fetch(u, { headers: { Authorization: `Bearer ${localStorage.getItem('sds_token')}` } }).then((r) => r.status))), urls);

// ---------------------------------------------------------------- the teaching dean, created through the API
{
  const call = async (method, url, token, body) => {
    const res = await fetch(`${APP}/api${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const signIn = async ([email, password]) => (await call('POST', '/auth/login', undefined, { email, password })).json?.data;
  if (!(await signIn(USERS.derya))) {
    const dean = await signIn(USERS.dekan);
    const head = await signIn(USERS.baskan);
    const BM = (await call('GET', '/org/departments', dean.token)).json.data.departments.find((d) => d.code === 'BM');
    const term = (await call('GET', '/org/terms', dean.token)).json.data.terms.find((t) => t.status === 'ACIK');
    const rows = async () => (await call('GET', `/department/${BM._id}/offerings?termId=${term._id}`, head.token)).json.data.rows;
    const bil207 = (await rows()).find((x) => x.definition.code === 'BIL207');
    if (!bil207.offering) await call('POST', `/department/${BM._id}/offerings/status`, head.token, { termId: term._id, definitionId: bil207.definition._id, status: 'AKTIF' });
    const offering = (await rows()).find((x) => x.definition.code === 'BIL207').offering;
    const created = await call('POST', '/admin/users', dean.token, { name: 'Derya', surname: 'Yalçın', email: USERS.derya[0], personnelNumber: 'D010', role: 'DEKANLIK', department: BM._id });
    const temporary = created.json.data.temporaryPassword;
    const first = await signIn([USERS.derya[0], temporary]);
    await call('POST', '/auth/change-password', first.token, { currentPassword: temporary, newPassword: USERS.derya[1], confirmPassword: USERS.derya[1] });
    const assigned = await call('PUT', `/department/${BM._id}/offerings/${offering._id}/instructors`, head.token, { instructorIds: [first.user._id] });
    check('Dekanlık hesabı açılır, Bölüm Başkanlığı BIL207 dersini atar', created.status === 201 && assigned.status === 200);
  }
}

console.log('# Ders veren Dekanlık hesabı');
{
  const p = await open(1366, 850);
  await login(p, 'derya');
  check('girişte Dekanlık Yönetimi açılır, düğmede o seçilidir', new URL(p.url()).pathname === '/yonetim' && (await switchState(p)) === 'Dekanlık Yönetimi*|Öğretim Elemanı', await switchState(p));
  const admin = await navLabels(p);
  check('fakülte menüsünde ders, iyileştirme ve yapay zekâ bağlantısı yok', admin.includes('Akademik Dönemler') && !admin.includes('Derslerim') && !admin.some((x) => /İyileştirme|Yapay Zekâ/.test(x)), admin.join(','));
  await p.getByRole('button', { name: 'Öğretim Elemanı' }).first().click();
  await p.waitForURL('**/dersler');
  await p.locator('main a[href^="/dersler/"]').first().waitFor({ timeout: 15000 }).catch(() => {});
  const teach = await navLabels(p);
  check('Öğretim Elemanı alanında fakülte menüsü yok', (await switchState(p)) === 'Dekanlık Yönetimi|Öğretim Elemanı*' && teach.includes('Derslerim') && !teach.includes('Akademik Dönemler'), teach.join(','));
  const list = await text(p);
  check('yalnızca atanan ders (BIL207) listelenir', list.includes('BIL207') && !list.includes('BIL301') && !list.includes('BIL203'), list.slice(0, 200));
  await shot(p, 'calisma-dekan-ders');
  for (const [name, url] of [['başka dersin sayfası', `/dersler/${ids.course}`], ['başka dersin sınav sonuçları', `/sinavlar/${ids.midterm}/analiz`]]) {
    await go(p, url);
    const t = await text(p);
    check(`doğrudan adres kapalı: ${name}`, /erişim yetkiniz yok|bulunamadı/i.test(t) && !/Ortalama|Ad Soyad/.test(t), t.slice(0, 160));
  }
  const s = await statuses(p, [`/api/courses/${ids.course}`, `/api/courses/${ids.course}/term-evaluation`, `/api/exams/${ids.midterm}`, `/api/exams/${ids.midterm}/papers`, `/api/exams/${ids.midterm}/statistics`, '/api/admin/overview']);
  check('API: başka dersin sınavı, notları ve kâğıtları 403; fakülte işleri 200', s.slice(0, 5).every((x) => x === 403) && s[5] === 200, s.join(','));
  await go(p, '/dersler');
  await p.getByRole('button', { name: 'Dekanlık Yönetimi' }).first().click();
  await p.waitForURL('**/yonetim');
  check('geri geçiş: Dekanlık Yönetimi', (await switchState(p)) === 'Dekanlık Yönetimi*|Öğretim Elemanı');
  await p.context().close();
}

console.log('# Ders ataması olmayan Dekanlık hesabı');
{
  const p = await open(1366, 850);
  await login(p, 'dekan');
  check('girişte Dekanlık Yönetimi açılır, geçiş düğmesi görünür', new URL(p.url()).pathname === '/yonetim' && (await switchState(p)) === 'Dekanlık Yönetimi*|Öğretim Elemanı', await switchState(p));
  const menu = await navLabels(p);
  check('Dekanlık menüsünde "Yapay Zekâ ve Analiz" yok', !menu.some((x) => /Yapay Zekâ/.test(x)) && menu.includes('Değerlendirme Kuralları'), menu.join(','));
  await go(p, '/yonetim/ayarlar');
  check('eski yapay zekâ adresi Değerlendirme Kuralları’na yönlenir, analiz eşikleri orada', new URL(p.url()).pathname === '/yonetim/degerlendirme-kurallari' && /Analiz eşikleri/.test(await text(p)));
  await go(p, '/yonetim');
  await p.getByRole('button', { name: 'Öğretim Elemanı' }).first().click();
  await p.waitForURL('**/dersler');
  await p.getByText('Henüz öğretim elemanı olarak atandığınız ders bulunmuyor.').waitFor({ timeout: 15000 }).catch(() => {});
  check('Öğretim Elemanı alanı boş durum gösterir, menüde yalnızca Derslerim', /Henüz öğretim elemanı olarak atandığınız ders bulunmuyor\./.test(await text(p)) && (await navLabels(p)).join() === 'Derslerim' && (await switchState(p)) === 'Dekanlık Yönetimi|Öğretim Elemanı*', (await navLabels(p)).join(','));
  await shot(p, 'calisma-dekan-derssiz');
  for (const url of ['/soru-bankasi', `/dersler/${ids.course}`, `/sinavlar/${ids.midterm}/analiz`]) {
    await go(p, url);
    const t = await text(p);
    check(`${url}: boş durum, ders verisi yok`, /Henüz öğretim elemanı olarak atandığınız ders bulunmuyor/.test(t) && !/Ortalama|Ad Soyad|BIL301/.test(t), t.slice(0, 160));
  }
  const s = await statuses(p, [`/api/courses/${ids.course}`, `/api/exams/${ids.midterm}`, '/api/question-bank', '/api/admin/overview', '/api/ai/requests']);
  check('API: ders, sınav, soru bankası 403; fakülte 200; yapay zekâ kayıtları 403', s[0] === 403 && s[1] === 403 && s[2] === 403 && s[3] === 200 && s[4] === 403, s.join(','));
  const ai = await p.evaluate(() => fetch('/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('sds_token')}` }, body: JSON.stringify({ aiPolicy: { allowExternalProcessing: true, allowStudentAnswerProcessing: true } }) }).then((r) => r.status));
  check('API: Dekanlık yapay zekâ veri iznini değiştiremez (403)', ai === 403, String(ai));
  await go(p, '/dersler');
  await p.getByRole('button', { name: 'Dekanlık Yönetimi' }).first().click();
  await p.waitForURL('**/yonetim');
  check('geri geçiş: Dekanlık Yönetimi', (await switchState(p)) === 'Dekanlık Yönetimi*|Öğretim Elemanı');
  await p.getByRole('button', { name: 'Yardım' }).click();
  const help = await p.getByRole('menuitem').allTextContents();
  check('Yardım menüsü: Hızlı Tur ve Kullanım Kılavuzu, "Kullanıcı Rolleri" yok', help.map((x) => x.trim()).join() === 'Hızlı Tur,Kullanım Kılavuzu', help.join(','));
  await p.context().close();
}

console.log('# Bölüm Başkanlığı ve iyileştirme önerileri');
{
  const p = await open(1366, 850);
  await login(p, 'baskan');
  check('"Bölüm Yönetimi | Öğretim Elemanı" düğmesi', (await switchState(p)) === 'Bölüm Yönetimi*|Öğretim Elemanı', await switchState(p));
  const menu = await navLabels(p);
  check('Bölüm Başkanlığı menüsünde "Program Çıktıları" yok', !menu.includes('Program Çıktıları') && menu.includes('Bologna Dersleri'), menu.join(','));
  await go(p, '/bolum/program-ciktilari');
  check('eski Program Çıktıları adresi Genel Bakış’a yönlenir', new URL(p.url()).pathname === '/bolum');
  await p.context().close();
  const q = await open(1366, 850);
  await login(q, 'hoca');
  await go(q, `/dersler/${ids.course}?sekme=iyilestirme`);
  const tabs = await q.getByRole('tab').allTextContents();
  check('İyileştirme sekmesi yok; eski bağlantı Raporlar sekmesini ve önerileri açar', !tabs.some((x) => /İyileştirme/.test(x)) && (await q.getByRole('tab', { selected: true }).textContent()) === 'Raporlar' && /İyileştirme önerileri/.test(await text(q)), tabs.join(','));
  await q.context().close();
}

console.log('# Giriş yapmadan açılan sayfalar');
for (const [w, h, size] of [[1366, 850, 'masa'], [820, 1180, 'tablet'], [390, 844, 'telefon']]) {
  const p = await open(w, h);
  const api = [];
  p.on('request', (r) => r.url().includes('/api/') && api.push(new URL(r.url()).pathname));
  for (const path of ['/', '/hizli-tur', '/hizli-tur?adim=9', '/kilavuz', '/giris', '/sifremi-unuttum']) {
    p.problems.length = 0;
    await go(p, path);
    const o = await overflow(p);
    const body = await p.locator('body').innerText();
    const leak = ['Ayşe', 'Mehmet', 'BIL301', 'Bitirme', 'bitirme', 'GEMINI', 'JWT', 'Kullanıcı Rolleri'].filter((x) => body.includes(x));
    check(`${size} ${path}: hata, taşma, ad veya gizli bilgi yok`, !p.problems.length && !o.scroll && !leak.length, [p.problems.join(' | '), o.scroll && 'yatay kayma', leak.join(',')].filter(Boolean).join(' / '));
  }
  check(`${size}: akademik API çağrılmaz`, api.every((u) => /^\/api\/(auth\/me|health)/.test(u)), api.join(','));
  await go(p, '/');
  const links = (await p.locator('header a:visible').allTextContents()).map((x) => x.trim()).filter((x) => x && x !== 'İçeriğe geç');
  const cards = (await p.locator('main ul a').allTextContents()).length;
  check(`${size}: üst menü yalnızca Hızlı Tur, Kullanım Kılavuzu (telefonda Kılavuz) ve Sisteme Giriş; üç ana işlem`, links.slice(1).join() === (size === 'telefon' ? 'Sisteme Giriş,Hızlı Tur,Kılavuz' : 'Hızlı Tur,Kullanım Kılavuzu,Sisteme Giriş') && cards === 3, `${links.join(',')} / ${cards}`);
  await go(p, '/roller');
  check(`${size}: eski /roller adresi kılavuza yönlenir`, new URL(p.url()).pathname === '/kilavuz');
  await go(p, '/dersler');
  check(`${size}: kapalı sayfa girişe yönlendirir, oturumsuz API 401`, new URL(p.url()).pathname === '/giris' && (await p.evaluate(() => fetch('/api/courses').then((r) => r.status))) === 401);
  await p.context().close();
}

console.log(`\n${pass} geçti, ${fail} kaldı`);
await close();
process.exit(fail ? 1 : 0);
