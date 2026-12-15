import crypto from 'node:crypto';
import sharp from 'sharp';
import { THEMES, esc, buildFontFaceCss, wrapSvg } from './theme.mjs';
import { getIconPath } from './icons.mjs';
import { computeStreaks } from './data.mjs';

// 5x7 pixel font for uppercase letters A-Z and space
const PIXEL_FONT_5X7 = {
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function getPixelGlyph(ch) {
  return PIXEL_FONT_5X7[ch.toUpperCase()] || PIXEL_FONT_5X7[' '];
}

export async function buildAvatarGrid(avatarPath) {
  const size = 40;
  const { data } = await sharp(avatarPath)
    .resize(size, size, { fit: 'cover', position: 'attention' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgbAt = (idx) => [data[idx * 3], data[idx * 3 + 1], data[idx * 3 + 2]];
  const cornerIdxs = [0, size - 1, (size - 1) * size, size * size - 1];
  let bgR = 0, bgG = 0, bgB = 0;
  for (const idx of cornerIdxs) {
    const [r, g, b] = rgbAt(idx);
    bgR += r; bgG += g; bgB += b;
  }
  bgR /= 4; bgG /= 4; bgB /= 4;

  const colorDist = (idx) => {
    const [r, g, b] = rgbAt(idx);
    return Math.hypot(r - bgR, g - bgG, b - bgB);
  };

  // Flood-fill from the 4 corners using RGB colour difference
  const BG_THRESH = 42;
  const isBg = new Uint8Array(size * size);
  const queue = [...cornerIdxs];
  for (const idx of queue) {
    if (colorDist(idx) < BG_THRESH) isBg[idx] = 1;
  }
  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head];
    if (!isBg[idx]) continue;
    const x = idx % size;
    const y = Math.floor(idx / size);
    const neighbors = [];
    if (x > 0) neighbors.push(idx - 1);
    if (x < size - 1) neighbors.push(idx + 1);
    if (y > 0) neighbors.push(idx - size);
    if (y < size - 1) neighbors.push(idx + size);
    for (const n of neighbors) {
      if (!isBg[n] && colorDist(n) < BG_THRESH) {
        isBg[n] = 1;
        queue.push(n);
      }
    }
  }

  // Keep only the largest connected component (hair, face, neck, top of jacket)
  const compId = new Int32Array(size * size);
  let curComp = 0;
  let bestComp = 0;
  let bestCount = 0;
  for (let i = 0; i < size * size; i++) {
    if (isBg[i] || compId[i] !== 0) continue;
    curComp++;
    const compQueue = [i];
    compId[i] = curComp;
    for (let h = 0; h < compQueue.length; h++) {
      const idx = compQueue[h];
      const x = idx % size;
      const y = Math.floor(idx / size);
      const ns = [];
      if (x > 0) ns.push(idx - 1);
      if (x < size - 1) ns.push(idx + 1);
      if (y > 0) ns.push(idx - size);
      if (y < size - 1) ns.push(idx + size);
      for (const n of ns) {
        if (!isBg[n] && compId[n] === 0) {
          compId[n] = curComp;
          compQueue.push(n);
        }
      }
    }
    if (compQueue.length > bestCount) {
      bestCount = compQueue.length;
      bestComp = curComp;
    }
  }
  for (let i = 0; i < size * size; i++) {
    if (!isBg[i] && compId[i] !== bestComp) isBg[i] = 1;
  }

  // Subject-only luminance & contrast stretch (2nd to 98th percentile)
  const lum = new Float32Array(size * size);
  const subjLums = [];
  for (let i = 0; i < size * size; i++) {
    const [r, g, b] = rgbAt(i);
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    if (!isBg[i]) subjLums.push(lum[i]);
  }
  subjLums.sort((a, b) => a - b);
  const pLow = subjLums[Math.floor(subjLums.length * 0.02)] ?? 0;
  const pHigh = subjLums[Math.floor(subjLums.length * 0.98)] ?? 255;
  const span = Math.max(1, pHigh - pLow);

  const grid = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isBg[idx]) {
        row.push(0);
      } else {
        const clamped = Math.min(1, Math.max(0, (lum[idx] - pLow) / span));
        const darkness = 1 - clamped;
        const shade = Math.min(6, Math.max(1, Math.round(darkness * 5) + 1));
        row.push(shade);
      }
    }
    grid.push(row);
  }
  return grid;
}

function wrapText(text, maxChars) {
  const words = text.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= maxChars) {
      cur = (cur + ' ' + w).trim();
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

// 1. HEADER CARD (1280x420)
export async function renderHeaderCard(config, themeName, avatarGrid) {
  const t = THEMES[themeName];
  const width = 1280;
  const height = 420;
  const name = (config.name || 'RAHUL').toUpperCase();
  const role = config.role || '';
  const location = config.location || '';

  const textForFont = `${name} ${role} ${location} @${config.username}`;
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  // Left: 40x40 avatar grid
  const avSize = 8;
  const avGap = 1;
  const avStep = avSize + avGap; // 9px -> 40*9 = 360px
  const avX0 = 36;
  const avY0 = 30;

  let avatarRects = '';
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const shade = avatarGrid[y][x];
      const fill = t.avatarShades[shade];
      const delay = ((x + y) * 0.015).toFixed(3);
      avatarRects += `<rect class="av-sq" x="${avX0 + x * avStep}" y="${avY0 + y * avStep}" width="${avSize}" height="${avSize}" rx="2" fill="${fill}" style="animation-delay:${delay}s"/>`;
    }
  }

  // Right: 5x7 pixel font on contribution-like grid
  // 5 chars * 5 cols + 4 spaces * 1 col = 29 cols; pad to 31 cols x 9 rows
  const cols = 31;
  const rows = 9;
  const sqSize = 22;
  const sqGap = 4;
  const sqStep = sqSize + sqGap; // 26px -> 31*26 = 806px
  const gridX0 = 440;
  const gridY0 = 40;

  const activeSet = new Set();
  for (let i = 0; i < name.length; i++) {
    const glyph = getPixelGlyph(name[i]);
    const colOffset = 1 + i * 6;
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] === '1') {
          activeSet.add(`${colOffset + gx},${1 + gy}`);
        }
      }
    }
  }

  let nameGridRects = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isName = activeSet.has(`${c},${r}`);
      const pseudoRand = ((c * 37 + r * 17) % 4);
      const bgFill = t.squares[pseudoRand === 0 ? 0 : 1];
      const x = gridX0 + c * sqStep;
      const y = gridY0 + r * sqStep;
      if (isName) {
        const delay = (0.3 + c * 0.045).toFixed(3);
        nameGridRects += `<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${bgFill}"/>`;
        nameGridRects += `<rect class="name-sq" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${t.squares[3]}" style="animation-delay:${delay}s"/>`;
      } else {
        nameGridRects += `<rect class="bg-sq" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${bgFill}"/>`;
      }
    }
  }

  const roleLines = wrapText(role, 64);
  let roleSvg = '';
  roleLines.forEach((line, idx) => {
    roleSvg += `<text x="${gridX0}" y="${308 + idx * 28}" font-size="19" font-weight="700" fill="${t.text}">${esc(line)}</text>`;
  });

  const locY = 308 + roleLines.length * 28 + 14;
  const locSvg = `<text x="${gridX0}" y="${locY}" font-size="15" fill="${t.secondary}">@${esc(config.username)}  ·  ${esc(location)}</text>`;

  const styles = `
    @keyframes avPop {
      0% { opacity: 0; transform: scale(0.5); }
      8%, 84% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.5); }
    }
    @keyframes nameLight {
      0%, 4% { opacity: 0; }
      10%, 82% { opacity: 1; }
      90%, 100% { opacity: 0; }
    }
    @keyframes sweep {
      0%, 15% { transform: translateX(-180px); opacity: 0; }
      25% { opacity: 0.35; }
      45% { transform: translateX(800px); opacity: 0.35; }
      50%, 100% { transform: translateX(800px); opacity: 0; }
    }
    .av-sq { transform-box: fill-box; transform-origin: center; animation: avPop 12s ease-in-out infinite; }
    .name-sq { animation: nameLight 12s ease-in-out infinite; }
    .sweep-bar { animation: sweep 12s ease-in-out infinite; }
  `;

  const body = `
    <defs>
      <clipPath id="nameClip">
        <rect x="${gridX0}" y="${gridY0}" width="${cols * sqStep}" height="${rows * sqStep}" rx="4"/>
      </clipPath>
    </defs>
    ${avatarRects}
    ${nameGridRects}
    <g clip-path="url(#nameClip)">
      <rect class="sweep-bar" x="${gridX0}" y="${gridY0}" width="120" height="${rows * sqStep}" fill="#FFFFFF" opacity="0"/>
    </g>
    <g class="meta-text">
      ${roleSvg}
      ${locSvg}
    </g>
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: `${name} - GitHub Profile Header`,
  });
}

// 2. ABOUT CARD (1280x260) - git log --graph
export async function renderAboutCard(config, themeName) {
  const t = THEMES[themeName];
  const width = 1280;
  const commits = config.about || [];
  const rowH = 48;
  const height = 84 + commits.length * rowH;

  let textForFont = 'git log --graph --oneline (HEAD -> main) ';
  for (const c of commits) {
    textForFont += `${shortHash(c.message)} ${c.message} ${c.date} `;
  }
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  let rowsSvg = '';
  const lineX = 52;
  const startY = 82;
  const lineTotalH = Math.max(0, (commits.length - 1) * rowH);

  commits.forEach((c, idx) => {
    const y = startY + idx * rowH;
    const hash = shortHash(c.message);
    const delay = (0.3 + idx * 0.45).toFixed(2);
    const headBadge = idx === 0 ? `<tspan fill="${t.squares[3]}" font-weight="700"> (HEAD -&gt; main)</tspan>` : '';
    rowsSvg += `
      <g class="commit-row" style="animation-delay:${delay}s">
        <rect x="${lineX - 7}" y="${y - 11}" width="14" height="14" rx="3" fill="${idx === 0 ? t.squares[4] : t.squares[3]}"/>
        <text x="84" y="${y}" font-size="14" fill="${t.squares[3]}" font-weight="700">${esc(hash)}</text>
        <text x="156" y="${y}" font-size="14" fill="${t.text}">${esc(c.message)}${headBadge}</text>
        <text x="${width - 36}" y="${y}" font-size="13" fill="${t.secondary}" text-anchor="end">${esc(c.date)}</text>
      </g>
    `;
  });

  const styles = `
    @keyframes drawLine {
      0%, 5% { stroke-dashoffset: ${lineTotalH}; }
      25%, 85% { stroke-dashoffset: 0; }
      95%, 100% { stroke-dashoffset: ${lineTotalH}; }
    }
    @keyframes commitIn {
      0% { opacity: 0; transform: translateX(-8px); }
      10%, 85% { opacity: 1; transform: translateX(0); }
      94%, 100% { opacity: 0; transform: translateX(-8px); }
    }
    .branch-line {
      stroke-dasharray: ${lineTotalH};
      animation: drawLine 12s ease-in-out infinite;
    }
    .commit-row {
      animation: commitIn 12s ease-in-out infinite;
    }
  `;

  const body = `
    <text x="36" y="42" font-size="15" font-weight="700" fill="${t.secondary}">$ git log --graph --oneline</text>
    <line class="branch-line" x1="${lineX}" y1="${startY - 4}" x2="${lineX}" y2="${startY - 4 + lineTotalH}" stroke="${t.squares[2]}" stroke-width="3" stroke-linecap="round"/>
    ${rowsSvg}
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: 'About - git log',
  });
}

// 3. STACK CARD (1280 wide, 8 square tiles per row)
export async function renderStackCard(config, themeName) {
  const t = THEMES[themeName];
  const width = 1280;
  const stack = config.stack || [];
  const cols = 8;
  const rows = Math.ceil(stack.length / cols);
  const tileW = 136;
  const tileH = 104;
  const gapX = 16;
  const gapY = 16;
  const x0 = 36;
  const y0 = 64;
  const height = y0 + rows * tileH + (rows - 1) * gapY + 28;

  const textForFont = `TECH STACK ${stack.join(' ')}`;
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  let tilesSvg = '';
  stack.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = x0 + c * (tileW + gapX);
    const y = y0 + r * (tileH + gapY);
    const iconPath = getIconPath(item);
    const delay = (idx * 0.12).toFixed(2);
    tilesSvg += `
      <g class="stack-tile" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="8" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
        <svg x="${x + tileW / 2 - 16}" y="${y + 20}" width="32" height="32" viewBox="0 0 24 24">
          <path d="${iconPath}" fill="${t.squares[3]}"/>
        </svg>
        <text x="${x + tileW / 2}" y="${y + 78}" font-size="12" font-weight="700" fill="${t.text}" text-anchor="middle">${esc(item)}</text>
      </g>
    `;
  });

  const styles = `
    @keyframes flipTile {
      0% { opacity: 0; transform: scaleY(0.2); }
      10%, 84% { opacity: 1; transform: scaleY(1); }
      94%, 100% { opacity: 0; transform: scaleY(0.2); }
    }
    .stack-tile {
      transform-box: fill-box;
      transform-origin: center;
      animation: flipTile 12s ease-in-out infinite;
    }
  `;

  const body = `
    <text x="36" y="40" font-size="15" font-weight="700" fill="${t.secondary}">TECH STACK</text>
    ${tilesSvg}
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: 'Tech Stack',
  });
}

// 4. STATS CARD (630x280, half width)
export async function renderStatsCard(data, themeName) {
  const t = THEMES[themeName];
  const width = 630;
  const height = 280;
  const metrics = [
    { label: 'Commits', value: data.commits || 0 },
    { label: 'PRs', value: data.pullRequests || 0 },
    { label: 'Issues', value: data.issues || 0 },
    { label: 'Stars', value: data.stars || 0 },
    { label: 'Repos', value: data.repos || 0 },
  ];

  const sampleLabel = data.isSample ? 'Sample data' : '';
  const textForFont = `GITHUB STATS ${sampleLabel} ${metrics.map((m) => `${m.label} ${m.value}`).join(' ')}`;
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  const maxBlocks = 8;
  const blockW = 46;
  const blockH = 14;
  const blockGap = 4;
  const baseY = 224;
  const startX = 68;
  const colStep = 108;

  let towersSvg = '';
  metrics.forEach((m, mIdx) => {
    const x = startX + mIdx * colStep;
    const blocks = m.value <= 0 ? 1 : Math.min(maxBlocks, Math.max(1, Math.round(Math.log10(m.value + 1) * 2.8)));
    for (let b = 0; b < blocks; b++) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((b + 1) / maxBlocks) * 4)));
      const delay = (mIdx * 0.18 + b * 0.08).toFixed(2);
      towersSvg += `<rect class="stat-block" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${t.squares[shadeIdx]}" style="animation-delay:${delay}s"/>`;
    }
    const topY = baseY - blocks * (blockH + blockGap) - 8;
    const labelDelay = (mIdx * 0.18 + blocks * 0.08).toFixed(2);
    towersSvg += `<text class="stat-num" x="${x + blockW / 2}" y="${topY}" font-size="14" font-weight="700" fill="${t.text}" text-anchor="middle" style="animation-delay:${labelDelay}s">${m.value}</text>`;
    towersSvg += `<text x="${x + blockW / 2}" y="${baseY + 22}" font-size="12" fill="${t.secondary}" text-anchor="middle">${esc(m.label)}</text>`;
  });

  const styles = `
    @keyframes dropBlock {
      0% { opacity: 0; transform: translateY(-22px); }
      10%, 84% { opacity: 1; transform: translateY(0); }
      94%, 100% { opacity: 0; transform: translateY(-22px); }
    }
    .stat-block, .stat-num { animation: dropBlock 11s ease-out infinite; }
  `;

  const body = `
    <text x="28" y="38" font-size="15" font-weight="700" fill="${t.secondary}">GITHUB STATS</text>
    ${data.isSample ? `<text x="${width - 28}" y="38" font-size="11" fill="${t.secondary}" text-anchor="end">Sample data</text>` : ''}
    ${towersSvg}
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: 'GitHub Stats',
  });
}

// 5. LANGUAGES CARD (630x280, half width)
export async function renderLanguagesCard(data, themeName) {
  const t = THEMES[themeName];
  const width = 630;
  const height = 280;
  const langs = (data.languages || []).slice(0, 5);
  const totalSize = langs.reduce((s, l) => s + l.size, 0) || 1;

  // Allocate 100 squares proportionally
  const items = langs.map((l, idx) => ({
    name: l.name,
    pct: Math.round((l.size / totalSize) * 100),
    fill: t.squares[4 - (idx % 4)],
  }));
  const sumPct = items.reduce((s, i) => s + i.pct, 0);
  if (items.length > 0 && sumPct !== 100) {
    items[0].pct += 100 - sumPct;
  }

  const sampleLabel = data.isSample ? 'Sample data' : '';
  const textForFont = `LANGUAGES ${sampleLabel} ${items.map((i) => `${i.name} ${i.pct}%`).join(' ')}`;
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  // 10x10 grid on the left
  const sqSize = 15;
  const sqGap = 3;
  const sqStep = sqSize + sqGap;
  const gridX0 = 32;
  const gridY0 = 64;

  const flatColors = [];
  for (const item of items) {
    for (let k = 0; k < item.pct; k++) flatColors.push(item.fill);
  }
  while (flatColors.length < 100) flatColors.push(t.squares[0]);

  let gridSvg = '';
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const delay = (i * 0.02).toFixed(2);
    gridSvg += `<rect class="lang-sq" x="${gridX0 + c * sqStep}" y="${gridY0 + r * sqStep}" width="${sqSize}" height="${sqSize}" rx="3" fill="${flatColors[i]}" style="animation-delay:${delay}s"/>`;
  }

  // Legend on the right
  let legendSvg = '';
  items.forEach((item, idx) => {
    const y = 84 + idx * 34;
    legendSvg += `
      <rect x="252" y="${y - 11}" width="12" height="12" rx="3" fill="${item.fill}"/>
      <text x="274" y="${y}" font-size="13" font-weight="700" fill="${t.text}">${esc(item.name)}</text>
      <text x="${width - 32}" y="${y}" font-size="13" fill="${t.secondary}" text-anchor="end">${item.pct}%</text>
    `;
  });

  const styles = `
    @keyframes langPop {
      0% { opacity: 0; transform: scale(0.4); }
      10%, 84% { opacity: 1; transform: scale(1); }
      94%, 100% { opacity: 0; transform: scale(0.4); }
    }
    .lang-sq { transform-box: fill-box; transform-origin: center; animation: langPop 12s ease-in-out infinite; }
  `;

  const body = `
    <text x="28" y="38" font-size="15" font-weight="700" fill="${t.secondary}">LANGUAGES</text>
    ${data.isSample ? `<text x="${width - 28}" y="38" font-size="11" fill="${t.secondary}" text-anchor="end">Sample data</text>` : ''}
    ${gridSvg}
    ${legendSvg}
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: 'Languages',
  });
}

// 6. STREAK CARD (1280x230)
export async function renderStreakCard(data, themeName) {
  const t = THEMES[themeName];
  const width = 1280;
  const height = 230;
  const streaks = computeStreaks(data.calendar || { weeks: [] });

  const sampleLabel = data.isSample ? 'Sample data' : '';
  const textForFont = `CONTRIBUTION STREAK ${sampleLabel} Total ${streaks.total} Current ${streaks.current.count} days Longest ${streaks.longest.count} days ${streaks.longest.start} ${streaks.longest.end} ${streaks.current.start} ${streaks.current.end}`;
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  const weeks = (data.calendar?.weeks || []).slice(-52);
  const sqSize = 13;
  const sqGap = 3;
  const sqStep = sqSize + sqGap; // 16px -> 52*16 = 832px
  const gridX0 = 36;
  const gridY0 = 64;

  let calSvg = '';
  let longestIdx = 0;
  weeks.forEach((w, wIdx) => {
    (w.contributionDays || []).forEach((d, dIdx) => {
      const c = d.contributionCount || 0;
      const level = c === 0 ? 0 : c <= 2 ? 1 : c <= 4 ? 2 : c <= 7 ? 3 : 4;
      const x = gridX0 + wIdx * sqStep;
      const y = gridY0 + dIdx * sqStep;
      const inLongest = streaks.longest.start && d.date >= streaks.longest.start && d.date <= streaks.longest.end;
      if (inLongest) {
        const delay = (0.4 + longestIdx * 0.08).toFixed(2);
        longestIdx += 1;
        calSvg += `<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2" fill="${t.squares[1]}"/>`;
        calSvg += `<rect class="streak-sq" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2" fill="${t.squares[4]}" style="animation-delay:${delay}s"/>`;
      } else {
        calSvg += `<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2" fill="${t.squares[level]}"/>`;
      }
    });
  });

  const statsX = 905;
  const statsSvg = `
    <text x="${statsX}" y="78" font-size="12" fill="${t.secondary}">TOTAL CONTRIBUTIONS</text>
    <text x="${statsX}" y="102" font-size="22" font-weight="700" fill="${t.text}">${streaks.total}</text>

    <text x="${statsX}" y="136" font-size="12" fill="${t.secondary}">CURRENT STREAK</text>
    <text x="${statsX}" y="158" font-size="18" font-weight="700" fill="${t.text}">${streaks.current.count} days</text>

    <text x="${statsX}" y="188" font-size="12" fill="${t.secondary}">LONGEST STREAK (${esc(streaks.longest.start)} → ${esc(streaks.longest.end)})</text>
    <text x="${statsX}" y="210" font-size="18" font-weight="700" fill="${t.squares[3]}">${streaks.longest.count} days</text>
  `;

  const styles = `
    @keyframes streakLit {
      0%, 4% { opacity: 0; transform: scale(0.6); }
      12%, 84% { opacity: 1; transform: scale(1); }
      94%, 100% { opacity: 0; transform: scale(0.6); }
    }
    .streak-sq { transform-box: fill-box; transform-origin: center; animation: streakLit 13s ease-in-out infinite; }
  `;

  const body = `
    <text x="36" y="40" font-size="15" font-weight="700" fill="${t.secondary}">CONTRIBUTION STREAK</text>
    ${data.isSample ? `<text x="${width - 36}" y="40" font-size="11" fill="${t.secondary}" text-anchor="end">Sample data</text>` : ''}
    ${calSvg}
    ${statsSvg}
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: 'Contribution Streak',
  });
}

// 7a. PROJECTS HEADING CARD (1280x64)
export async function renderProjectsHeadingCard(themeName) {
  const t = THEMES[themeName];
  const width = 1280;
  const height = 64;
  const fontCss = await buildFontFaceCss('FEATURED PROJECTS', { bold: true });
  const body = `
    <rect x="28" y="25" width="14" height="14" rx="3" fill="${t.squares[3]}"/>
    <text x="52" y="38" font-size="16" font-weight="700" fill="${t.text}">FEATURED PROJECTS</text>
  `;
  return wrapSvg({ width, height, themeName, fontCss, styles: '', body, title: 'Featured Projects' });
}

// 7b. PROJECT CARD (630x210, half width)
export async function renderProjectCard(project, themeName) {
  const t = THEMES[themeName];
  const width = 630;
  const height = 210;
  const descLines = wrapText(project.description || '', 64).slice(0, 3);
  const tags = project.tags || [];
  const textForFont = `${project.name} ${descLines.join(' ')} ${project.language} ${tags.join(' ')}`;
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  let descSvg = '';
  descLines.forEach((line, idx) => {
    descSvg += `<text x="28" y="${78 + idx * 22}" font-size="13" fill="${t.secondary}">${esc(line)}</text>`;
  });

  let tagsSvg = '';
  let tagX = 160;
  tags.forEach((tag, idx) => {
    const tagW = tag.length * 7.5 + 18;
    const delay = (0.2 + idx * 0.15).toFixed(2);
    tagsSvg += `
      <g class="tag-pill" style="animation-delay:${delay}s">
        <rect x="${tagX}" y="158" width="${tagW}" height="24" rx="4" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
        <text x="${tagX + tagW / 2}" y="174" font-size="11" fill="${t.text}" text-anchor="middle">${esc(tag)}</text>
      </g>
    `;
    tagX += tagW + 8;
  });

  const styles = `
    @keyframes tagIn {
      0% { opacity: 0; transform: translateY(4px); }
      10%, 84% { opacity: 1; transform: translateY(0); }
      94%, 100% { opacity: 0; transform: translateY(4px); }
    }
    .tag-pill { animation: tagIn 11s ease-in-out infinite; }
  `;

  const body = `
    <rect x="28" y="28" width="14" height="14" rx="3" fill="${t.squares[3]}"/>
    <text x="52" y="40" font-size="17" font-weight="700" fill="${t.text}">${esc(project.name)}</text>
    ${descSvg}
    <circle cx="34" cy="170" r="5" fill="${t.squares[3]}"/>
    <text x="46" y="174" font-size="12" font-weight="700" fill="${t.text}">${esc(project.language)}</text>
    ${tagsSvg}
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: project.name,
  });
}

// 8. LINK CARD (300x76)
export async function renderLinkCard(link, themeName) {
  const t = THEMES[themeName];
  const width = 300;
  const height = 76;
  const fontCss = await buildFontFaceCss(link.name, { bold: true });
  const iconPath = getIconPath(link.name);

  const styles = `
    @keyframes pulseSq {
      0%, 100% { opacity: 0.7; }
      50% { opacity: 1; }
    }
    .link-sq { animation: pulseSq 10s ease-in-out infinite; }
  `;

  const body = `
    <rect class="link-sq" x="24" y="20" width="36" height="36" rx="6" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
    <svg x="31" y="27" width="22" height="22" viewBox="0 0 24 24">
      <path d="${iconPath}" fill="${t.squares[3]}"/>
    </svg>
    <text x="76" y="44" font-size="16" font-weight="700" fill="${t.text}">${esc(link.name)}</text>
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: link.name,
  });
}

// 9. FOOTER CARD (1280x96)
export async function renderFooterCard(themeName) {
  const t = THEMES[themeName];
  const width = 1280;
  const height = 96;
  const textForFont = '$ git push origin main Everything up-to-date';
  const fontCss = await buildFontFaceCss(textForFont, { bold: true });

  const totalSq = 28;
  const sqSize = 14;
  const sqGap = 4;
  const startX = 320;
  let barSvg = '';
  for (let i = 0; i < totalSq; i++) {
    const delay = (0.2 + i * 0.06).toFixed(2);
    const x = startX + i * (sqSize + sqGap);
    barSvg += `<rect x="${x}" y="41" width="${sqSize}" height="${sqSize}" rx="3" fill="${t.squares[0]}"/>`;
    barSvg += `<rect class="push-sq" x="${x}" y="41" width="${sqSize}" height="${sqSize}" rx="3" fill="${t.squares[3]}" style="animation-delay:${delay}s"/>`;
  }

  const styles = `
    @keyframes pushFill {
      0% { opacity: 0; transform: scale(0.5); }
      10%, 84% { opacity: 1; transform: scale(1); }
      94%, 100% { opacity: 0; transform: scale(0.5); }
    }
    @keyframes doneText {
      0%, 22% { opacity: 0; }
      28%, 84% { opacity: 1; }
      94%, 100% { opacity: 0; }
    }
    .push-sq { transform-box: fill-box; transform-origin: center; animation: pushFill 10s ease-in-out infinite; }
    .done-msg { animation: doneText 10s ease-in-out infinite; }
  `;

  const body = `
    <text x="36" y="53" font-size="15" font-weight="700" fill="${t.text}">$ git push origin main</text>
    ${barSvg}
    <text class="done-msg" x="${width - 36}" y="53" font-size="14" font-weight="700" fill="${t.squares[3]}" text-anchor="end">Everything up-to-date</text>
  `;

  return wrapSvg({
    width,
    height,
    themeName,
    fontCss,
    styles,
    body,
    title: 'Footer - git push origin main',
  });
}
