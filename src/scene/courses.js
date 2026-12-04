import { PALETTE, ROLE } from '../palette.js';

const { jade, sky, sand, ink } = PALETTE;

// Course registry. `control` is a closed loop on the XZ plane; layout entries are lap fractions
// (boostPads: [frac, lat], itemRows: frac, rocks: [frac, lat, radius]).
// theme.sky: Preetham parameters (turbidity, rayleigh, mie, mieG), the sun's elevation and azimuth in degrees
// (azimuth 0 is +z, 90 is +x; the light, sky, fog and water all use this sun), and the palette tint: the sky's
// colour is pulled toward a horizon-to-zenith ramp by `tint` (0..1) at Preetham's luminance, scaled by `exposure`.
// cloudShade scales the horizon colour into the clouds' shadow side. theme.fog: exponential height fog, `density`
// per metre at height `base`, falling off as exp(-falloff * height). envIntensity scales scene.environment.
// theme.foliage: the tree mix and density on the banks and the far shores (see scene/foliage.js; mix entries are
// { species, weight, scale: [min, max], sink } on the banks and the hills, { species, band: [t0, t1], scale } on peaks).
// theme.props colours the rocks, snow mounds and scenery meshes; theme.grade is the LUT grade spec (see scene/grade.js).
// theme.water: sigma is the Beer–Lambert absorption per metre (r, g, b), scatter the colour of deep water,
// maxDepth and laneDepth the open-sea and lane-centre depths in metres, bed the [sand, rock] colours of the bed
// (rock matches the rock meshes, so the waterline around a rock has no seam).
export const COURSES = [
  {
    id: 'shoals',
    name: 'Sunny Shoals',
    blurb: 'Tropical lagoon with palm beaches and a lighthouse. Sweeping bends, one big jump.',
    control: [
      [0, 0], [150, -20], [280, 40], [330, 160], [260, 260], [140, 240], [60, 320], [-80, 330],
      [-200, 260], [-230, 140], [-150, 70], [-250, -40], [-220, -160], [-100, -180], [-40, -90],
    ],
    layout: {
      boostPads: [[0.16, 7], [0.45, -7], [0.66, 0], [0.92, -9]],
      itemRows: [0.07, 0.29, 0.53, 0.77],
      rocks: [[0.38, 9, 3.4], [0.6, -10, 3.8], [0.85, 8, 3.2]],
    },
    landmark: 'lighthouse',
    theme: {
      sky: {
        turbidity: 2, rayleigh: 1, mie: 0.003, mieG: 0.8, elevation: 50, azimuth: 52,
        zenith: ROLE.skyTop, horizon: ROLE.skyHorizon, tint: 0.9, exposure: 0.34, cloudShade: 0.5,
      },
      fog: { density: 0.001, falloff: 0.012, base: 0 },
      sunColor: ROLE.sun, sunIntensity: 2.3, hemiSky: ROLE.hemiSky, hemiGround: ROLE.hemiGround, hemiIntensity: 0.95,
      envIntensity: 0.5,
      water: {
        sigma: [0.5, 0.13, 0.085], scatter: ROLE.waterScatter, maxDepth: 14, laneDepth: 5, bed: [ROLE.bedSand, ROLE.stone],
      },
      waterFoam: ROLE.waterFoam,
      mapLine: ROLE.mapLine,
      bank: [ROLE.bankWetSand, ROLE.bankSand, ROLE.bankSandHi, ROLE.bankGrass, ROLE.bankGrassDeep],
      rock: ROLE.stone,
      decor: 'tropical',
      props: {
        stone: ROLE.stone, hill: jade[500], hillRim: ROLE.bankSand,
      },
      grade: { lift: [0.02, 0.025, 0.02], gamma: 1, gain: [1, 1, 0.98], saturation: 1.06, huePull: 0.3 },
      foliage: {
        banks: {
          spacing: 4.5, density: 0.72,
          mix: [
            { species: 'palm', weight: 0.45, scale: [0.95, 1.4] },
            { species: 'broadleaf', weight: 0.35, scale: [0.9, 1.35] },
            { species: 'broadleaf', weight: 0.2, scale: [0.35, 0.5], sink: 1.2 },
          ],
        },
        far: { spacing: 7, mix: [{ species: 'palm', weight: 0.35, scale: [1.3, 1.8] }, { species: 'broadleaf', weight: 0.65, scale: [1.4, 2] }] },
      },
    },
  },
  {
    id: 'fjord',
    name: 'Glacier Fjord',
    blurb: 'Icy fjord under snowy peaks. A long straight, tight S-bends and a hairpin.',
    control: [
      [-90, -234], [54, -236], [180, -229], [248, -184], [261, -108], [221, -45], [252, 23], [212, 90],
      [221, 158], [171, 216], [90, 212], [41, 149], [18, 63], [-22, 9], [-81, 14], [-108, 81],
      [-117, 180], [-166, 230], [-229, 194], [-243, 99], [-211, 18], [-252, -72], [-234, -171],
    ],
    layout: {
      boostPads: [[0.1, -6], [0.3, 7], [0.62, -7], [0.86, 6]],
      itemRows: [0.05, 0.26, 0.5, 0.74],
      rocks: [[0.2, -9, 3.2], [0.44, 9, 3.6], [0.8, -8, 3.4]],
    },
    landmark: 'iceArch',
    theme: {
      sky: {
        turbidity: 2.5, rayleigh: 1.2, mie: 0.003, mieG: 0.82, elevation: 28, azimuth: 150,
        zenith: sky[600], horizon: sky[50], tint: 0.9, exposure: 0.34, cloudShade: 0.55,
      },
      fog: { density: 0.0016, falloff: 0.03, base: 0 },
      sunColor: sand[50], sunIntensity: 2.0, hemiSky: sky[50], hemiGround: ink[500], hemiIntensity: 1.05,
      envIntensity: 0.5,
      water: { sigma: [0.35, 0.11, 0.08], scatter: sky[800], maxDepth: 40, laneDepth: 10, bed: [jade[100], sky[200]] },
      waterFoam: ROLE.waterFoam,
      mapLine: sky[500],
      bank: [ink[700], ink[500], ink[200], PALETTE.foam, sky[50]],
      rock: sky[200],
      decor: 'alpine',
      props: {
        mound: sky[50], stone: ink[500], hill: ink[500], hillRim: PALETTE.foam, ice: sky[200], floe: sky[50], iceGlow: sky[700],
      },
      grade: { lift: [0.01, 0.02, 0.035], gamma: 1.02, gain: [0.98, 1, 1.02], saturation: 0.95, huePull: 0.25 },
      foliage: {
        banks: {
          spacing: 4.2, density: 0.68,
          mix: [{ species: 'pine', weight: 0.6, scale: [0.8, 1.3] }, { species: 'snowPine', weight: 0.4, scale: [0.8, 1.3] }],
        },
        far: {
          spacing: 12,
          mix: [{ species: 'pine', band: [0.02, 0.3], scale: [1.6, 2.4] }, { species: 'snowPine', band: [0.3, 0.5], scale: [1.6, 2.4] }],
        },
      },
    },
  },
];
