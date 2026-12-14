export type BotCollection = 'figurines' | 'desk';

export type BotAction =
  | 'idle'
  | 'thinking'
  | 'coding'
  | 'searching'
  | 'talking'
  | 'celebrate'
  | 'error'
  | 'sleeping'
  | 'signature';

export type FaceExpression =
  | 'happy'
  | 'blink'
  | 'wide'
  | 'squint'
  | 'joy'
  | 'talk'
  | 'dizzy'
  | 'sleep'
  | 'poke';

export interface MaterialRamp {
  id: number;
  name: string;
  colors: [string, string, string, string];
  outline?: string;
  emissive?: boolean;
  noOutline?: boolean;
}

export interface VoxelSample {
  x: number;
  y: number;
  z: number;
  mat: number;
  nx: number;
  ny: number;
  nz: number;
  emissive: boolean;
  noOutline: boolean;
}

export interface VoxelPart {
  id: number;
  key: string;
  label: string;
  sx: number;
  sy: number;
  sz: number;
  ox: number;
  oy: number;
  oz: number;
  voxels: Uint8Array;
  flags: Uint8Array;
  nxBuf: Float32Array;
  nyBuf: Float32Array;
  nzBuf: Float32Array;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  surface: VoxelSample[];
  all: VoxelSample[];
}

export interface PartTransform {
  partKey: string;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  hidden?: boolean;
}

export interface ParticleVoxel {
  x: number;
  y: number;
  z: number;
  size: number;
  mat: number;
  emissive?: boolean;
  noOutline?: boolean;
  partId?: number;
}

export interface FaceSpec {
  anchorPart: string;
  surfaceRadius: number;
  centerZ: number;
  eyeSpacing: number;
  eyeZOffset: number;
  cheekZOffset: number;
  mouthZOffset: number;
  expression: FaceExpression;
  lookX: number;
  lookY: number;
  talkOpen: number;
  cheekColor: string;
  eyeColor?: string;
  mouthColor?: string;
}

export interface MonsterPose {
  parts: PartTransform[];
  particles: ParticleVoxel[];
  face: FaceSpec;
  shadowRadiusX: number;
  shadowRadiusY: number;
  shadowAlpha: number;
  rootBobZ: number;
}

export interface SlicePreviewSpec {
  partKey: string;
  z: number;
  label: string;
}

export interface BotSpecies {
  id: string;
  num: string;
  name: string;
  collection: BotCollection;
  role: string;
  accent: string;
  accentSoft: string;
  tagline: string;
  description: string;
  signatureLabel: string;
  signatureDesc: string;
  palette: MaterialRamp[];
  parts: Record<string, VoxelPart>;
  slicePreviews: SlicePreviewSpec[];
  totalSlices: number;
  defaultYaw: number;
  buildPose: (
    action: BotAction,
    time: number,
    actionElapsed: number,
    pokeElapsed: number,
  ) => MonsterPose;
}
