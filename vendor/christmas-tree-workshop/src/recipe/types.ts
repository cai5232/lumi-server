export type Vec2 = [number, number]
export type Vec3 = [number, number, number]

export type SceneId =
  | 'nordic-night'
  | 'fireside-cabin'
  | 'snowy-dawn'
  | 'starlight-observatory'
  | 'winter-garden'
  | 'velvet-parlor'

export type TreeMorphology = 'classic' | 'lush' | 'slim' | 'alpine'

export type TopperStyle = 'star' | 'snowflake' | 'crescent' | 'crystal' | 'bow'

export type WrapPattern = 'solid' | 'striped' | 'polka' | 'plaid' | 'foil'

export type OrnamentFinish = 'vintage' | 'glossy' | 'matte' | 'frosted'

export type GiftMountMode = 'hanging' | 'orbiting' | 'base-ring'

export type IdleAnimation = 'spin' | 'bob' | 'sway' | 'pulse' | 'none'

export type PolyhedronKind = 'icosahedron' | 'dodecahedron' | 'octahedron' | 'tetrahedron'

export interface MaterialSpec {
  color: string
  roughness?: number
  metalness?: number
  emissive?: string
  emissiveIntensity?: number
  opacity?: number
  transmission?: number
  ior?: number
  clearcoat?: number
  flatShading?: boolean
  doubleSided?: boolean
  vertexColors?: boolean
}

export interface NodeTransform {
  name?: string
  position?: Vec3
  rotation?: Vec3
  scale?: Vec3 | number
}

export interface GroupNode extends NodeTransform {
  type: 'group'
  children: ModelNode[]
}

export interface RadialArrayNode extends NodeTransform {
  type: 'radialArray'
  count: number
  radius: number
  startAngle?: number
  arc?: number
  faceOutward?: boolean
  tilt?: number
  yStep?: number
  children: ModelNode[]
}

export interface SpiralArrayNode extends NodeTransform {
  type: 'spiralArray'
  count: number
  height: number
  radiusBottom: number
  radiusTop: number
  turns: number
  startAngle?: number
  scaleStart?: number
  scaleEnd?: number
  tiltOutward?: number
  faceOutward?: boolean
  children: ModelNode[]
}

export interface BoxNode extends NodeTransform {
  type: 'box'
  width: number
  height: number
  depth: number
  widthSegments?: number
  heightSegments?: number
  depthSegments?: number
  material: MaterialSpec
}

export interface SphereNode extends NodeTransform {
  type: 'sphere'
  radius: number
  widthSegments?: number
  heightSegments?: number
  phiStart?: number
  phiLength?: number
  thetaStart?: number
  thetaLength?: number
  material: MaterialSpec
}

export interface EllipsoidNode extends NodeTransform {
  type: 'ellipsoid'
  rx: number
  ry: number
  rz: number
  segments?: number
  material: MaterialSpec
}

export interface CylinderNode extends NodeTransform {
  type: 'cylinder'
  radiusTop: number
  radiusBottom: number
  height: number
  radialSegments?: number
  openEnded?: boolean
  material: MaterialSpec
}

export interface ConeNode extends NodeTransform {
  type: 'cone'
  radius: number
  height: number
  radialSegments?: number
  openEnded?: boolean
  material: MaterialSpec
}

export interface CapsuleNode extends NodeTransform {
  type: 'capsule'
  radius: number
  length: number
  capSegments?: number
  radialSegments?: number
  material: MaterialSpec
}

export interface TorusNode extends NodeTransform {
  type: 'torus'
  radius: number
  tube: number
  radialSegments?: number
  tubularSegments?: number
  arc?: number
  material: MaterialSpec
}

export interface TorusKnotNode extends NodeTransform {
  type: 'torusKnot'
  radius: number
  tube: number
  tubularSegments?: number
  radialSegments?: number
  p?: number
  q?: number
  material: MaterialSpec
}

export interface PolyhedronNode extends NodeTransform {
  type: 'polyhedron'
  shape: PolyhedronKind
  radius: number
  detail?: number
  material: MaterialSpec
}

export interface LatheNode extends NodeTransform {
  type: 'lathe'
  points: Vec2[]
  segments?: number
  phiStart?: number
  phiLength?: number
  material: MaterialSpec
}

export interface ExtrudeBevel {
  enabled?: boolean
  thickness?: number
  size?: number
  segments?: number
}

export interface ExtrudeNode extends NodeTransform {
  type: 'extrude'
  outline: Vec2[]
  holes?: Vec2[][]
  depth: number
  bevel?: ExtrudeBevel
  curveSegments?: number
  material: MaterialSpec
}

export interface TubeNode extends NodeTransform {
  type: 'tube'
  points: Vec3[]
  radius: number
  tubularSegments?: number
  radialSegments?: number
  closed?: boolean
  material: MaterialSpec
}

export interface CustomMeshNode extends NodeTransform {
  type: 'mesh'
  vertices: number[]
  indices?: number[]
  normals?: number[]
  colors?: number[]
  material: MaterialSpec
}

export type ModelNode =
  | GroupNode
  | RadialArrayNode
  | SpiralArrayNode
  | BoxNode
  | SphereNode
  | EllipsoidNode
  | CylinderNode
  | ConeNode
  | CapsuleNode
  | TorusNode
  | TorusKnotNode
  | PolyhedronNode
  | LatheNode
  | ExtrudeNode
  | TubeNode
  | CustomMeshNode

export interface ProceduralModelSpec {
  kind: 'procedural'
  parts: ModelNode[]
  idleAnimation?: IdleAnimation
  scale?: number
  rotation?: Vec3
}

export interface GlbModelSpec {
  kind: 'glb'
  src?: string
  dataBase64?: string
  idleAnimation?: IdleAnimation
  scale?: number
  rotation?: Vec3
}

export type GiftModelSpec = ProceduralModelSpec | GlbModelSpec

export interface GiftWrappingSpec {
  boxColor?: string
  ribbonColor?: string
  pattern?: WrapPattern
  size?: number
}

export interface GiftPlacementHint {
  angle?: number
  y?: number
  pinned?: boolean
}

export interface GiftInput {
  id?: string
  title: string
  note: string
  wrapping?: GiftWrappingSpec
  placement?: GiftPlacementHint
  model: GiftModelSpec
}

export interface TreeConfigInput {
  morphology?: TreeMorphology
  height?: number
  tiers?: number
  fullness?: number
  snowDusting?: number
  foliageColors?: string[]
  trunkColor?: string
  topper?: TopperStyle
  topperColor?: string
  seed?: number
  /** Optional original 3D sculpture replacing the preset pine tree body */
  body?: GiftModelSpec
  /** Optional original 3D sculpture replacing the preset tree topper */
  topperModel?: GiftModelSpec
  /** Optional original 3D sculpture replacing the preset snowy plinth */
  plinthModel?: GiftModelSpec
  /** How wrapped gift boxes attach around the tree */
  giftMount?: GiftMountMode
  /** Optional explicit radial envelope samples [y, radius] for custom tree bodies */
  envelopeProfile?: Vec2[]
}

export interface LightingConfigInput {
  fairyLights?: boolean
  lightColors?: string[]
  twinkleSpeed?: number
  garland?: boolean
  garlandColor?: string
  exposure?: number
}

export interface DecorationsConfigInput {
  ornamentCount?: number
  ornamentColors?: string[]
  ornamentFinish?: OrnamentFinish
  snowfall?: boolean
  snowDensity?: number
}

export interface WrappingConfigInput {
  palette?: Array<{ boxColor: string; ribbonColor: string; pattern?: WrapPattern }>
  defaultPattern?: WrapPattern
}

export interface MetaConfigInput {
  title: string
  subtitle?: string
  recipient?: string
  sender: string
  dateLabel?: string
  locationLabel?: string
  language?: 'zh-Hans' | 'en' | 'ja'
  allowCustomize?: boolean
}

export interface RecipeInput {
  schemaVersion?: '1.0'
  meta: MetaConfigInput
  scene?: SceneId
  tree?: TreeConfigInput
  lighting?: LightingConfigInput
  decorations?: DecorationsConfigInput
  wrapping?: WrappingConfigInput
  gifts: GiftInput[]
}

export interface PlacedGift {
  id: string
  index: number
  title: string
  note: string
  wrapping: {
    boxColor: string
    ribbonColor: string
    pattern: WrapPattern
    size: number
  }
  placement: {
    angle: number
    y: number
    radius: number
    x: number
    z: number
    pinned: boolean
  }
  model: GiftModelSpec
}

export interface TreeTier {
  y: number
  r: number
  h: number
}

export interface ResolvedTreeConfig {
  morphology: TreeMorphology
  height: number
  tiers: number
  fullness: number
  snowDusting: number
  foliageColors: string[]
  trunkColor: string
  topper: TopperStyle
  topperColor: string
  seed: number
  tierSpecs: TreeTier[]
  body?: GiftModelSpec
  topperModel?: GiftModelSpec
  plinthModel?: GiftModelSpec
  giftMount: GiftMountMode
  envelopeProfile?: Vec2[]
}

export interface ResolvedLightingConfig {
  fairyLights: boolean
  lightColors: string[]
  twinkleSpeed: number
  garland: boolean
  garlandColor: string
  exposure: number
}

export interface ResolvedDecorationsConfig {
  ornamentCount: number
  ornamentColors: string[]
  ornamentFinish: OrnamentFinish
  snowfall: boolean
  snowDensity: number
}

export interface ResolvedMetaConfig {
  title: string
  subtitle: string
  recipient: string
  sender: string
  dateLabel: string
  locationLabel: string
  language: 'zh-Hans' | 'en' | 'ja'
  allowCustomize: boolean
}

export interface LayoutDiagnostics {
  giftCount: number
  minPairClearance: number
  minBranchClearance: number
  overlapsResolved: number
  warnings: string[]
}

export interface ResolvedRecipe {
  schemaVersion: '1.0'
  meta: ResolvedMetaConfig
  scene: SceneId
  tree: ResolvedTreeConfig
  lighting: ResolvedLightingConfig
  decorations: ResolvedDecorationsConfig
  gifts: PlacedGift[]
  diagnostics: LayoutDiagnostics
}
