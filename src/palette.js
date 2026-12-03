// The game's one colour source. 60-30-10: jade carries large surfaces, sky the secondary ones,
// pastel yellow (sand) the accents. Values are '#rrggbb' so CSS, canvas and THREE.Color all take them.
export const PALETTE = {
  jade: {
    50: '#edf8f2', 100: '#d3efdf', 200: '#a8dfc2', 300: '#74c9a0', 400: '#45ad7f',
    500: '#2b9166', 600: '#207653', 700: '#1a5d43', 800: '#144634', 900: '#0e3125',
  },
  sky: {
    50: '#eef8fd', 100: '#d7eefa', 200: '#b0ddf4', 300: '#7fc6ec', 400: '#51abde',
    500: '#3190cb', 600: '#2575aa', 700: '#1e5c87', 800: '#174565', 900: '#102f46',
  },
  sand: {
    50: '#fffcf0', 100: '#fff7d9', 200: '#fff0b8', 300: '#fbe594', 400: '#f4d572',
    500: '#e6bf52', 600: '#c99f3a', 700: '#a07c2c', 800: '#735a20', 900: '#4b3b16',
  },
  ink: {
    100: '#e3e9ec', 200: '#c5cfd5', 300: '#a2afb7', 400: '#808e98', 500: '#64727c',
    600: '#4d5961', 700: '#39434a', 800: '#263036', 900: '#142026',
  },
  foam: '#f7fcfb',
};

const { jade, sky, sand, ink, foam } = PALETTE;

// Semantic names. UI roles feed CSS (as --ui-panel and so on) and the HUD canvases.
// Environment roles are the default (Sunny Shoals) look; a course theme may pick other tokens.
export const ROLE = {
  uiPanel: jade[800],
  uiPanelDeep: jade[900],
  uiSecondary: sky[600],
  uiSecondaryDeep: sky[800],
  uiBorder: sky[300],
  uiInfo: sky[200],
  uiAccent: sand[300],
  uiAccentHi: sand[100],
  uiAccentDeep: sand[700],
  uiText: foam,
  uiTextOnAccent: ink[900],
  uiMuted: ink[200],
  uiShade: ink[900],

  skyTop: sky[500],
  skyHorizon: sky[100],
  sun: sand[100],
  hemiSky: sky[50],
  hemiGround: jade[700],
  waterDeep: sky[700],
  waterLane: sky[400],
  waterShallow: sky[200],
  waterFoam: foam,
  bankWetSand: sand[600],
  bankSand: sand[200],
  bankSandHi: sand[300],
  bankGrass: jade[400],
  bankGrassDeep: jade[600],
  foliage: jade[600],
  foliageHi: jade[400],
  trunk: sand[800],
  stone: ink[400],
};

// 'rgb(r g b / a)' for canvas strokes that need transparency.
export function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16} ${(n >> 8) & 255} ${n & 255} / ${a})`;
}

const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

// Writes --jade-500, --foam, --ui-panel ... on :root. Call once before the UI shows.
export function applyCssTokens(root = document.documentElement) {
  for (const [name, v] of Object.entries(PALETTE)) {
    if (typeof v === 'string') root.style.setProperty(`--${name}`, v);
    else for (const [step, hex] of Object.entries(v)) root.style.setProperty(`--${name}-${step}`, hex);
  }
  for (const [name, hex] of Object.entries(ROLE)) root.style.setProperty(`--${kebab(name)}`, hex);
}
