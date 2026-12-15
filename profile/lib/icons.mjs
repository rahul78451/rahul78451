import * as simpleIcons from 'simple-icons';

const SLUG_MAP = {
  python: 'siPython',
  pandas: 'siPandas',
  numpy: 'siNumpy',
  'power bi': 'siPowerbi',
  powerbi: 'siPowerbi',
  tableau: 'siTableau',
  'scikit-learn': 'siScikitlearn',
  scikitlearn: 'siScikitlearn',
  sql: 'siPostgresql',
  jupyter: 'siJupyter',
  tensorflow: 'siTensorflow',
  git: 'siGit',
  github: 'siGithub',
  'vs code': 'siVisualstudiocode',
  vscode: 'siVisualstudiocode',
  instagram: 'siInstagram',
  linkedin: 'siLinkedin',
  typescript: 'siTypescript',
  'node.js': 'siNodedotjs',
  fastapi: 'siFastapi',
  django: 'siDjango',
};

const FALLBACK_PATHS = {
  email: 'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm0 2v.2l9 5.8 9-5.8V7H3zm0 2.5V17h18V9.5l-8.5 5.5a1 1 0 0 1-1 0L3 9.5z',
  'power bi': 'M4 13h3v7H4v-7zm6-5h3v12h-3V8zm6-4h3v16h-3V4z',
  tableau: 'M11 2h2v4h4v2h-4v4h-2V8H7V6h4V2zm-7 9h2v3h3v2H6v3H4v-3H1v-2h3v-3zm14 0h2v3h3v2h-3v3h-2v-3h-3v-2h3v-3z',
  linkedin: 'M4 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM2.5 8.5h3V21h-3V8.5zm6 0h2.9v1.7h.1c.4-.8 1.5-1.9 3.3-1.9 3.5 0 4.2 2.3 4.2 5.3V21h-3v-6.5c0-1.5 0-3.5-2.1-3.5s-2.4 1.6-2.4 3.4V21h-3V8.5z',
  default: 'M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm9 0h7v7h-7v-7z',
};

export function getIconPath(name) {
  const key = name.trim().toLowerCase();
  const exportName = SLUG_MAP[key];
  if (exportName && simpleIcons[exportName]) {
    return simpleIcons[exportName].path;
  }
  return FALLBACK_PATHS[key] || FALLBACK_PATHS.default;
}
