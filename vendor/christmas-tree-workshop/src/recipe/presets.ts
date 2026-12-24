import type {
  OrnamentFinish,
  SceneId,
  TopperStyle,
  TreeMorphology,
  WrapPattern,
} from './types.ts'

export interface ScenePreset {
  id: SceneId
  label: string
  labelEn: string
  themeColor: string
  backgroundCss: string
  accentColor: string
  cardPaper: string
  cardInk: string
  plinthTop: string
  plinthEdge: string
  snowColor: string
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
  keyColor: string
  keyIntensity: number
  rimColor: string
  rimIntensity: number
  lowColor: string
  lowIntensity: number
  foliageColors: string[]
  trunkColor: string
  lightColors: string[]
  garlandColor: string
  ornamentColors: string[]
  ornamentFinish: OrnamentFinish
  topper: TopperStyle
  topperColor: string
  snowDusting: number
  snowDensity: number
  exposure: number
  wrappingPalette: Array<{ boxColor: string; ribbonColor: string; pattern: WrapPattern }>
}

export const SCENE_IDS: readonly SceneId[] = [
  'nordic-night',
  'fireside-cabin',
  'snowy-dawn',
  'starlight-observatory',
  'winter-garden',
  'velvet-parlor',
] as const

export const TREE_MORPHOLOGIES: readonly TreeMorphology[] = [
  'classic',
  'lush',
  'slim',
  'alpine',
] as const

export const TOPPER_STYLES: readonly TopperStyle[] = [
  'star',
  'snowflake',
  'crescent',
  'crystal',
  'bow',
] as const

export const WRAP_PATTERNS: readonly WrapPattern[] = [
  'solid',
  'striped',
  'polka',
  'plaid',
  'foil',
] as const

export const ORNAMENT_FINISHES: readonly OrnamentFinish[] = [
  'vintage',
  'glossy',
  'matte',
  'frosted',
] as const

export const SCENE_PRESETS: Record<SceneId, ScenePreset> = {
  'nordic-night': {
    id: 'nordic-night',
    label: '北欧冬夜',
    labelEn: 'Nordic Night',
    themeColor: '#071b28',
    backgroundCss: 'radial-gradient(ellipse at 50% 38%, #173d48 0%, #0d2938 38%, #071b28 78%)',
    accentColor: '#e8c770',
    cardPaper: '#f5ebd5',
    cardInk: '#2c3d35',
    plinthTop: '#d1e4de',
    plinthEdge: '#284954',
    snowColor: '#e4f0ed',
    hemiSky: '#d9edff',
    hemiGround: '#487068',
    hemiIntensity: 1.4,
    keyColor: '#ffe2b3',
    keyIntensity: 2.05,
    rimColor: '#80d4ef',
    rimIntensity: 1.25,
    lowColor: '#ffc184',
    lowIntensity: 0.55,
    foliageColors: ['#225342', '#2d624e', '#2f6950', '#214c3d', '#3d7558', '#366b51'],
    trunkColor: '#67483c',
    lightColors: ['#ffcf78', '#fff0b5', '#ffd894', '#ffaf82', '#cfeeff'],
    garlandColor: '#cda969',
    ornamentColors: ['#9c2538', '#d9bb67', '#e8dad1', '#86bdb9', '#994f6c', '#4c789c'],
    ornamentFinish: 'vintage',
    topper: 'star',
    topperColor: '#ffd77c',
    snowDusting: 0.28,
    snowDensity: 120,
    exposure: 1.15,
    wrappingPalette: [
      { boxColor: '#9d363e', ribbonColor: '#e8c770', pattern: 'solid' },
      { boxColor: '#b0c8bc', ribbonColor: '#9d3d45', pattern: 'striped' },
      { boxColor: '#d6a956', ribbonColor: '#8b3a48', pattern: 'polka' },
      { boxColor: '#445e75', ribbonColor: '#e7c478', pattern: 'plaid' },
      { boxColor: '#ca8196', ribbonColor: '#f7e6bf', pattern: 'solid' },
      { boxColor: '#f1e1be', ribbonColor: '#a33c42', pattern: 'foil' },
    ],
  },
  'fireside-cabin': {
    id: 'fireside-cabin',
    label: '壁炉木屋',
    labelEn: 'Fireside Cabin',
    themeColor: '#1f100c',
    backgroundCss: 'radial-gradient(ellipse at 50% 42%, #482419 0%, #2c1510 42%, #170b08 82%)',
    accentColor: '#f2ba68',
    cardPaper: '#f7ecd8',
    cardInk: '#3d2a20',
    plinthTop: '#9c6e4b',
    plinthEdge: '#563623',
    snowColor: '#f4ece1',
    hemiSky: '#ffe3c4',
    hemiGround: '#593322',
    hemiIntensity: 1.35,
    keyColor: '#ffba73',
    keyIntensity: 2.3,
    rimColor: '#ff9057',
    rimIntensity: 1.05,
    lowColor: '#ff8a47',
    lowIntensity: 0.78,
    foliageColors: ['#1e4832', '#28563a', '#316241', '#1a3d2a', '#3a6c48'],
    trunkColor: '#5c3828',
    lightColors: ['#ffcf6b', '#ffe8a3', '#ffa95c', '#ffd685'],
    garlandColor: '#d8a556',
    ornamentColors: ['#a6262f', '#dfae54', '#c9623b', '#f0dec2', '#6e2a35'],
    ornamentFinish: 'glossy',
    topper: 'star',
    topperColor: '#ffce6b',
    snowDusting: 0.12,
    snowDensity: 65,
    exposure: 1.18,
    wrappingPalette: [
      { boxColor: '#8e282e', ribbonColor: '#f0cc7a', pattern: 'plaid' },
      { boxColor: '#2d5240', ribbonColor: '#e9c372', pattern: 'solid' },
      { boxColor: '#d89b52', ribbonColor: '#7a2528', pattern: 'striped' },
      { boxColor: '#e8d9bd', ribbonColor: '#993232', pattern: 'polka' },
      { boxColor: '#6d3c2e', ribbonColor: '#f2cb79', pattern: 'foil' },
    ],
  },
  'snowy-dawn': {
    id: 'snowy-dawn',
    label: '初雪晨光',
    labelEn: 'Snowy Dawn',
    themeColor: '#1d3247',
    backgroundCss: 'radial-gradient(ellipse at 50% 34%, #4f6f8a 0%, #2d4963 45%, #182a3d 84%)',
    accentColor: '#f8d7a8',
    cardPaper: '#faf5ec',
    cardInk: '#2a3947',
    plinthTop: '#e6f0f5',
    plinthEdge: '#5b768c',
    snowColor: '#f2f8fc',
    hemiSky: '#eef7ff',
    hemiGround: '#7a94a8',
    hemiIntensity: 1.65,
    keyColor: '#fff0db',
    keyIntensity: 2.0,
    rimColor: '#b7ddff',
    rimIntensity: 1.35,
    lowColor: '#ffd4b8',
    lowIntensity: 0.45,
    foliageColors: ['#2d5e57', '#397067', '#457d72', '#26524b', '#50877a'],
    trunkColor: '#70584d',
    lightColors: ['#fff5d6', '#d9f0ff', '#ffe2c2', '#ffffff'],
    garlandColor: '#d8e3ea',
    ornamentColors: ['#e0eef5', '#c9a675', '#87aec7', '#d99aa6', '#f2e8d8'],
    ornamentFinish: 'frosted',
    topper: 'snowflake',
    topperColor: '#eaf6ff',
    snowDusting: 0.52,
    snowDensity: 170,
    exposure: 1.12,
    wrappingPalette: [
      { boxColor: '#5c7c96', ribbonColor: '#f5e4c8', pattern: 'striped' },
      { boxColor: '#e9dfd0', ribbonColor: '#7a95ab', pattern: 'polka' },
      { boxColor: '#c9939e', ribbonColor: '#f8efe2', pattern: 'solid' },
      { boxColor: '#8aa8a1', ribbonColor: '#f2d9b1', pattern: 'foil' },
      { boxColor: '#3d5870', ribbonColor: '#e8cfa6', pattern: 'plaid' },
    ],
  },
  'starlight-observatory': {
    id: 'starlight-observatory',
    label: '星穹天文台',
    labelEn: 'Starlight Observatory',
    themeColor: '#0e0c21',
    backgroundCss: 'radial-gradient(ellipse at 50% 35%, #272252 0%, #161336 42%, #0b091c 80%)',
    accentColor: '#f0cf7b',
    cardPaper: '#f3ecd9',
    cardInk: '#25233d',
    plinthTop: '#2a284f',
    plinthEdge: '#b89452',
    snowColor: '#d8ddf5',
    hemiSky: '#c7ceff',
    hemiGround: '#3b3769',
    hemiIntensity: 1.35,
    keyColor: '#ffe7b8',
    keyIntensity: 2.0,
    rimColor: '#93a6ff',
    rimIntensity: 1.5,
    lowColor: '#c9a4ff',
    lowIntensity: 0.55,
    foliageColors: ['#1a3d45', '#214d54', '#1f4452', '#173440', '#2b5963'],
    trunkColor: '#4c3a3a',
    lightColors: ['#ffe49e', '#b8d4ff', '#f7f1d5', '#d6b8ff'],
    garlandColor: '#d9b566',
    ornamentColors: ['#d9b65c', '#4c5ba8', '#8c69b5', '#dce6ff', '#2d396e'],
    ornamentFinish: 'glossy',
    topper: 'crescent',
    topperColor: '#f5d278',
    snowDusting: 0.22,
    snowDensity: 135,
    exposure: 1.16,
    wrappingPalette: [
      { boxColor: '#2c3566', ribbonColor: '#f0cf7b', pattern: 'foil' },
      { boxColor: '#5b457a', ribbonColor: '#f2dfb0', pattern: 'polka' },
      { boxColor: '#c9a659', ribbonColor: '#252c54', pattern: 'striped' },
      { boxColor: '#3a6275', ribbonColor: '#f4d98e', pattern: 'solid' },
      { boxColor: '#dfd6c5', ribbonColor: '#484f85', pattern: 'plaid' },
    ],
  },
  'winter-garden': {
    id: 'winter-garden',
    label: '冬日温室',
    labelEn: 'Winter Garden',
    themeColor: '#12241d',
    backgroundCss: 'radial-gradient(ellipse at 50% 38%, #28473a 0%, #193127 42%, #0e1e18 82%)',
    accentColor: '#e6c580',
    cardPaper: '#f6f0e2',
    cardInk: '#293b31',
    plinthTop: '#cfd9cc',
    plinthEdge: '#546b5c',
    snowColor: '#ebf2ea',
    hemiSky: '#e8f5e9',
    hemiGround: '#4a6652',
    hemiIntensity: 1.5,
    keyColor: '#fff1d1',
    keyIntensity: 2.0,
    rimColor: '#a6d9c1',
    rimIntensity: 1.15,
    lowColor: '#ffda9e',
    lowIntensity: 0.5,
    foliageColors: ['#2a5c44', '#376e50', '#447d59', '#25523d', '#548c62'],
    trunkColor: '#6b4e3d',
    lightColors: ['#ffe6a3', '#fff6d6', '#c8f0cf', '#ffd29e'],
    garlandColor: '#d9b979',
    ornamentColors: ['#c96859', '#e3c478', '#8ab89c', '#f0e4cf', '#b57b8e'],
    ornamentFinish: 'matte',
    topper: 'crystal',
    topperColor: '#dff5e8',
    snowDusting: 0.18,
    snowDensity: 85,
    exposure: 1.14,
    wrappingPalette: [
      { boxColor: '#6b8c74', ribbonColor: '#f4dfae', pattern: 'striped' },
      { boxColor: '#c76c5b', ribbonColor: '#f5e7cb', pattern: 'solid' },
      { boxColor: '#e6d8bd', ribbonColor: '#4e6e58', pattern: 'polka' },
      { boxColor: '#a87d8a', ribbonColor: '#f3dfb8', pattern: 'foil' },
      { boxColor: '#3f6350', ribbonColor: '#e8c47b', pattern: 'plaid' },
    ],
  },
  'velvet-parlor': {
    id: 'velvet-parlor',
    label: '丝绒客厅',
    labelEn: 'Velvet Parlor',
    themeColor: '#1f0d18',
    backgroundCss: 'radial-gradient(ellipse at 50% 38%, #472137 0%, #2c1322 42%, #170912 82%)',
    accentColor: '#f2d0a7',
    cardPaper: '#faf0e8',
    cardInk: '#3d2431',
    plinthTop: '#e3d0d5',
    plinthEdge: '#66344a',
    snowColor: '#f7edf1',
    hemiSky: '#ffe8f0',
    hemiGround: '#63374c',
    hemiIntensity: 1.45,
    keyColor: '#ffe0c7',
    keyIntensity: 2.1,
    rimColor: '#e8a9c8',
    rimIntensity: 1.25,
    lowColor: '#ffbe9c',
    lowIntensity: 0.58,
    foliageColors: ['#214b42', '#2c5c50', '#1e423b', '#35695b', '#275248'],
    trunkColor: '#5c3c36',
    lightColors: ['#ffe4b5', '#ffd1dc', '#fff5e0', '#f7c59f'],
    garlandColor: '#e3c08d',
    ornamentColors: ['#c96b86', '#ebcba0', '#f2e1e6', '#8a3753', '#b88ea8'],
    ornamentFinish: 'glossy',
    topper: 'bow',
    topperColor: '#d96c87',
    snowDusting: 0.24,
    snowDensity: 100,
    exposure: 1.15,
    wrappingPalette: [
      { boxColor: '#8c3350', ribbonColor: '#f3d4a3', pattern: 'foil' },
      { boxColor: '#d998ad', ribbonColor: '#f8ebd9', pattern: 'polka' },
      { boxColor: '#f0e2d5', ribbonColor: '#9e3e5c', pattern: 'striped' },
      { boxColor: '#4c324a', ribbonColor: '#ebd09e', pattern: 'solid' },
      { boxColor: '#b86878', ribbonColor: '#fae8cc', pattern: 'plaid' },
    ],
  },
}

export const MORPHOLOGY_PARAMS: Record<
  TreeMorphology,
  { baseRadiusFactor: number; taperPower: number; defaultTiers: number; defaultHeight: number; boughDroop: number }
> = {
  classic: { baseRadiusFactor: 0.38, taperPower: 0.96, defaultTiers: 8, defaultHeight: 6.0, boughDroop: -0.27 },
  lush: { baseRadiusFactor: 0.45, taperPower: 0.85, defaultTiers: 9, defaultHeight: 5.9, boughDroop: -0.22 },
  slim: { baseRadiusFactor: 0.29, taperPower: 1.05, defaultTiers: 8, defaultHeight: 6.4, boughDroop: -0.34 },
  alpine: { baseRadiusFactor: 0.35, taperPower: 1.14, defaultTiers: 10, defaultHeight: 6.6, boughDroop: -0.4 },
}
