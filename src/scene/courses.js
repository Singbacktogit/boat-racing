// Course registry. `control` is a closed loop on the XZ plane; layout entries are lap fractions
// (boostPads: [frac, lat], itemRows: frac, rocks: [frac, lat, radius]).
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
      skyTop: 0x2f7fd6, skyHorizon: 0xcdeefa, fogNear: 220, fogFar: 1150,
      sunColor: 0xfff1d8, sunIntensity: 2.3, hemiSky: 0xe4f6ff, hemiGround: 0x3d6b45, hemiIntensity: 1.15,
      waterDeep: 0x0a5a86, waterLane: 0x1fb8c8, waterShallow: 0x8fe8d6, waterFoam: 0xf4fbff,
      bank: [0xb59c66, 0xf0dca0, 0xe6d096, 0x6fb34a, 0x4c8a38],
      rock: 0x7d7f86,
      decor: 'tropical',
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
      skyTop: 0x4a78b8, skyHorizon: 0xdbe8f2, fogNear: 180, fogFar: 1050,
      sunColor: 0xfff6ea, sunIntensity: 2.0, hemiSky: 0xe8f2ff, hemiGround: 0x5a6a78, hemiIntensity: 1.25,
      waterDeep: 0x0c3f5a, waterLane: 0x2f9ea6, waterShallow: 0xa6e0dc, waterFoam: 0xf8fdff,
      bank: [0x4f5a60, 0x7b868c, 0xc9d3d9, 0xf3f7fa, 0xe6eef4],
      rock: 0xbfe3f2,
      decor: 'alpine',
    },
  },
];
