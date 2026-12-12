// Headless Edge driver for the disposable guide installation (localhost only, test accounts).
import { chromium } from 'playwright-core';
import fs from 'fs';
export const APP = process.env.APP ?? 'http://localhost:5174';
export const USERS = {
  dekan: ['admin@selcuk.edu.tr', 'Admin2026!'],
  baskan: ['mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!'],
  hoca: ['ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!'],
  yardimci: ['zeynep.arslan@selcuk.edu.tr', 'Yardimci2026!'],
  bilgi: ['bilgiislem@selcuk.edu.tr', 'Bilgi2026!'],
  ali: ['ali.demir@selcuk.edu.tr', 'Gecici2026!'],
};
let browser;
export async function open(width = 1440, height = 900, scale = 1) {
  browser ??= await chromium.launch({ channel: process.env.TARAYICI ?? 'msedge', headless: true });
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'tr-TR', acceptDownloads: true });
  const page = await ctx.newPage();
  page.problems = [];
  page.on('console', (m) => m.type() === 'error' && page.problems.push(`console: ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => page.problems.push(`pageerror: ${e.message.slice(0, 300)}`));
  page.on('response', (r) => r.status() >= 400 && page.problems.push(`${r.status()} ${r.request().method()} ${r.url().replace(APP, '')}`));
  return page;
}
export async function login(page, who, tour = false) {
  await page.goto(`${APP}/giris`);
  await page.getByLabel('E-posta').fill(USERS[who][0]);
  await page.getByLabel('Şifre', { exact: true }).fill(USERS[who][1]);
  await page.getByRole('button', { name: 'Giriş Yap' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/giris'));
  await page.waitForLoadState('networkidle');
  if (!tour) {
    const skip = page.getByRole('button', { name: /Turu Atla|Atla|Kapat/ }).first();
    if (await skip.isVisible().catch(() => false)) await skip.click();
  }
}
export async function go(page, path) {
  await page.goto(APP + path);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(350);
}
export async function shot(page, file, opts = {}) {
  fs.mkdirSync('out', { recursive: true });
  await page.screenshot({ path: `out/${file}.png`, fullPage: opts.full ?? false, ...(opts.clip && { clip: opts.clip }) });
}
/** Elements wider than the viewport and text cut without an ellipsis. */
export const overflow = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  return { scroll: document.documentElement.scrollWidth > w + 1, w, sw: document.documentElement.scrollWidth, els: [...document.querySelectorAll('main *, header *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > w + 2 && !e.closest('.overflow-x-auto, .overflow-auto, [data-scroll]'); }).slice(0, 5).map((e) => `${e.tagName}.${String(e.className?.baseVal ?? e.className).slice(0, 60)}`) };
});
export const close = () => browser?.close();
