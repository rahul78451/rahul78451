import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGithubData } from './lib/data.mjs';
import {
  buildAvatarGrid,
  renderHeaderCard,
  renderAboutCard,
  renderStackCard,
  renderStatsCard,
  renderLanguagesCard,
  renderStreakCard,
  renderProjectsHeadingCard,
  renderProjectCard,
  renderLinkCard,
  renderFooterCard,
} from './lib/cards.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const cardsDir = path.join(__dirname, 'cards');

function pictureTag(name, alt, width) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" />
  <img alt="${alt}" src="profile/cards/${name}-light.svg" width="${width}" />
</picture>`;
}

function linkedPicture(href, name, alt, width) {
  return `<a href="${href}">
  ${pictureTag(name, alt, width)}
</a>`;
}

async function writeCard(name, theme, svg) {
  await fs.writeFile(path.join(cardsDir, `${name}-${theme}.svg`), svg, 'utf8');
}

async function main() {
  const config = JSON.parse(await fs.readFile(path.join(__dirname, 'config.json'), 'utf8'));
  const data = await loadGithubData(__dirname);
  const avatarGrid = await buildAvatarGrid(path.join(__dirname, 'avatar.jpg'));

  await fs.mkdir(cardsDir, { recursive: true });

  for (const theme of ['light', 'dark']) {
    await writeCard('header', theme, await renderHeaderCard(config, theme, avatarGrid));
    await writeCard('about', theme, await renderAboutCard(config, theme));
    await writeCard('stack', theme, await renderStackCard(config, theme));
    await writeCard('stats', theme, await renderStatsCard(data, theme));
    await writeCard('languages', theme, await renderLanguagesCard(data, theme));
    await writeCard('streak', theme, await renderStreakCard(data, theme));
    await writeCard('projects-heading', theme, await renderProjectsHeadingCard(theme));
    await writeCard('footer', theme, await renderFooterCard(theme));

    for (let i = 0; i < (config.projects || []).length; i++) {
      await writeCard(`project-${i + 1}`, theme, await renderProjectCard(config.projects[i], theme));
    }

    for (let i = 0; i < (config.links || []).length; i++) {
      await writeCard(`link-${i + 1}`, theme, await renderLinkCard(config.links[i], theme));
    }
  }

  const projects = config.projects || [];
  const links = config.links || [];

  const readme = `<div align="center">

${pictureTag('header', `${config.name} - ${config.role}`, '100%')}

${pictureTag('about', 'About me as git log', '100%')}

${pictureTag('stack', 'Tech Stack', '100%')}

<p>
  ${pictureTag('stats', 'GitHub Stats', '49%')}
  ${pictureTag('languages', 'Top Languages', '49%')}
</p>

${pictureTag('streak', 'Contribution Streak', '100%')}

${pictureTag('projects-heading', 'Featured Projects', '100%')}

<p>
  ${projects[0] ? linkedPicture(projects[0].link, 'project-1', projects[0].name, '49%') : ''}
  ${projects[1] ? linkedPicture(projects[1].link, 'project-2', projects[1].name, '49%') : ''}
</p>
<p>
  ${projects[2] ? linkedPicture(projects[2].link, 'project-3', projects[2].name, '49%') : ''}
  ${projects[3] ? linkedPicture(projects[3].link, 'project-4', projects[3].name, '49%') : ''}
</p>

<p>
  ${links.map((l, i) => linkedPicture(l.url, `link-${i + 1}`, l.name, '23%')).join('\n  ')}
</p>

${pictureTag('footer', 'git push origin main - Everything up-to-date', '100%')}

</div>
`;

  await fs.writeFile(path.join(rootDir, 'README.md'), readme, 'utf8');
  console.log(`Rendered cards to profile/cards/ and updated README.md (sample=${data.isSample})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
