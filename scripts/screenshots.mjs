// CI screenshots at 360x800 against the built SPA shell (real Chrome).
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const base = process.env.SOFEY_URL || 'http://127.0.0.1:8791/';
mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2 });
page.on('console', m => console.log('[console]', m.type(), m.text().slice(0, 300)));
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 500)));
const shot = async (name) => {
  await page.waitForTimeout(1800);
  const text = (await page.evaluate(() => document.body.innerText || '')).replace(/\s+/g, ' ').slice(0, 400);
  console.log(`SHOT ${name} text: ${text}`);
  await page.screenshot({ path: `screenshots/sofey-ref-${name}-360x800.png` });
};
const clickText = async (label) => {
  const loc = page.getByRole('button', { name: new RegExp(`^${label}$`) }).last();
  await loc.click({ timeout: 8000 });
};
await page.goto(base, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => console.log('goto', String(e)));
await page.waitForTimeout(3000);
// Intro splash: tap to start if present
const intro = page.getByLabel(/intro\. Tap to start/i);
if (await intro.count()) { await intro.first().click().catch(() => {}); await page.waitForTimeout(1500); }
await shot('together');
try { await page.getByLabel('Background and ambience').click({ timeout: 5000 }); await shot('ambience');
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  const close = page.getByRole('button', { name: /close/i }).last();
  if (await close.count()) await close.click().catch(() => {});
} catch (e) { console.log('ambience failed', String(e).slice(0,200)); }
for (const [label, name] of [['Her','her'],['Routines','routines'],['Engine','engine'],['Together','together-again']]) {
  try { await clickText(label); await shot(name); } catch (e) { console.log(name, 'failed', String(e).slice(0,200)); }
}
try { await clickText('Talk'); await shot('call'); } catch (e) { console.log('call failed', String(e).slice(0,200)); }
await browser.close();
console.log('done');
