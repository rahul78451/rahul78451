import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fontsDir = path.resolve(__dirname, '..', 'fonts');

let regularFontBuf = null;
let boldFontBuf = null;

async function loadFonts() {
  if (!regularFontBuf) {
    regularFontBuf = await fs.readFile(path.join(fontsDir, 'JetBrainsMono-Regular.ttf'));
  }
  if (!boldFontBuf) {
    boldFontBuf = await fs.readFile(path.join(fontsDir, 'JetBrainsMono-Bold.ttf'));
  }
}

export const THEMES = {
  light: {
    card: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    secondary: '#7A5E5A',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    avatarShades: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E94D4D', '#E1141A', '#B90D13', '#9A0B10'],
  },
  dark: {
    card: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    secondary: '#A98F8B',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    avatarShades: ['#24100F', '#5A0D12', '#7A1015', '#9A1218', '#C21419', '#E1141A', '#FF5A5E'],
  },
};

export function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function buildFontFaceCss(text, { bold = false } = {}) {
  await loadFonts();
  const uniqueChars = Array.from(new Set(text + ' ')).join('');
  const regSub = await subsetFont(regularFontBuf, uniqueChars, { targetFormat: 'woff2' });
  let css = `@font-face { font-family: 'JetBrains Mono'; font-style: normal; font-weight: 400; src: url('data:font/woff2;base64,${regSub.toString('base64')}') format('woff2'); }`;
  if (bold) {
    const boldSub = await subsetFont(boldFontBuf, uniqueChars, { targetFormat: 'woff2' });
    css += `\n@font-face { font-family: 'JetBrains Mono'; font-style: normal; font-weight: 700; src: url('data:font/woff2;base64,${boldSub.toString('base64')}') format('woff2'); }`;
  }
  return css;
}

export function wrapSvg({ width, height, themeName, fontCss, styles, body, title }) {
  const t = THEMES[themeName];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
    ${fontCss}
    svg { font-family: 'JetBrains Mono', monospace; }
    ${styles}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        opacity: 1 !important;
        transform: none !important;
      }
    }
  </style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${t.card}" stroke="${t.border}" stroke-width="1"/>
  ${body}
</svg>`;
}
