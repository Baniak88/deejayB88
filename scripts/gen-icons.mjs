// Generuje ikony PNG (PWA + Android) z public/icons/icon.svg przy użyciu Playwright/Chromium.
// Użycie: node scripts/gen-icons.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = new URL('..', import.meta.url).pathname;
const svg = readFileSync(join(root, 'public/icons/icon.svg'), 'utf8');

async function render(page, size, { padding = 0, background = 'transparent', round = false } = {}) {
  const inner = size - padding * 2;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:${background};width:${size}px;height:${size}px;overflow:hidden">
    <div style="position:absolute;left:${padding}px;top:${padding}px;width:${inner}px;height:${inner}px;${round ? 'border-radius:50%;overflow:hidden' : ''}">
      ${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}
    </div></body></html>`);
  return page.screenshot({ omitBackground: background === 'transparent', type: 'png' });
}

const browser = await chromium.launch();
const page = await browser.newPage();
const out = (p, buf) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, buf); };

out(join(root, 'public/icons/icon-192.png'), await render(page, 192));
out(join(root, 'public/icons/icon-512.png'), await render(page, 512));
out(join(root, 'public/icons/icon-maskable-512.png'), await render(page, 512, { padding: 52, background: '#0b0c0f' }));

const res = join(root, 'android/app/src/main/res');
if (existsSync(res)) {
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, f] of Object.entries(dens)) {
    out(join(res, `mipmap-${d}/ic_launcher.png`), await render(page, Math.round(48 * f)));
    out(join(res, `mipmap-${d}/ic_launcher_round.png`), await render(page, Math.round(48 * f), { round: true }));
    // Adaptive icon foreground: 108dp, treść w bezpiecznej strefie 72dp
    out(join(res, `mipmap-${d}/ic_launcher_foreground.png`), await render(page, Math.round(108 * f), { padding: Math.round(18 * f) }));
  }
  // Ekrany startowe (splash): ciemne tło + ikona na środku, rozmiar jak istniejące pliki.
  const { readdirSync } = await import('node:fs');
  for (const dir of readdirSync(res).filter((d) => d.startsWith('drawable'))) {
    const p = join(res, dir, 'splash.png');
    if (!existsSync(p)) continue;
    const buf = readFileSync(p);
    const w = buf.readUInt32BE(16), hgt = buf.readUInt32BE(20);
    const icon = Math.round(Math.min(w, hgt) * 0.35);
    await page.setViewportSize({ width: w, height: hgt });
    await page.setContent(`<html><body style="margin:0;background:#0b0c0f;width:${w}px;height:${hgt}px;display:flex;align-items:center;justify-content:center">${svg.replace('<svg ', `<svg width="${icon}" height="${icon}" `)}</body></html>`);
    out(p, await page.screenshot({ type: 'png' }));
  }
}
await browser.close();
console.log('Icons generated');
