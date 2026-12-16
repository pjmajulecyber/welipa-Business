/**
 * Generates every icon from assets/branding/welipa-mark.svg using the preinstalled Chromium.
 * Run: node scripts/generate-branding.js
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'assets/branding/welipa-mark.svg'), 'utf8');
const wPath = src.match(/<path id="w"[^>]*\/>/)[0];
const PLUM = '#4A1B4F';

function svg({ bg, rx = 0, wScale = 1, wColor = '#FFFFFF', size = 1024 }) {
  const w = wPath.replace('fill="#FFFFFF"', `fill="${wColor}"`);
  const inner = wScale === 1 ? w : `<g transform="translate(${512 * (1 - wScale)} ${512 * (1 - wScale)}) scale(${wScale})">${w}</g>`;
  const rect = bg ? `<rect width="1024" height="1024" rx="${rx}" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${rect}${inner}</svg>`;
}

const outputs = [
  // iOS/Android legacy icon: full bleed; the OS applies its own mask.
  ['assets/images/icon.png', svg({ bg: PLUM }), 1024],
  // Android adaptive icon: W inside the 66% safe zone on a separate plum background.
  ['assets/images/android-icon-foreground.png', svg({ wScale: 0.66 }), 1024],
  ['assets/images/android-icon-background.png', svg({ bg: PLUM, wScale: 0.0001, wColor: PLUM }), 1024],
  ['assets/images/android-icon-monochrome.png', svg({ wScale: 0.66 }), 1024],
  // Splash: the rounded mark, shown centred on the app background.
  ['assets/images/splash-icon.png', svg({ bg: PLUM, rx: 224 }), 512],
  ['assets/images/favicon.png', svg({ bg: PLUM, rx: 224 }), 48],
  // In-app mark (welcome screen, Profile header).
  ['assets/branding/welipa-mark.png', svg({ bg: PLUM, rx: 224 }), 256],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, markup, size] of outputs) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${markup.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)}</body></html>`);
    await page.locator('svg').screenshot({ path: path.join(root, file), omitBackground: true });
    console.log('wrote', file);
  }
  await browser.close();
})();
