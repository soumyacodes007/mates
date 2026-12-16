import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_STONE = 1;
const MAT_MOSS = 2;
const MAT_AQUA = 3;
const MAT_PRISM = 4;
const MAT_COPPER = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_STONE,
    name: 'Basalt Shell',
    colors: ['#353a47', '#4b5263', '#666f85', '#8892ab'],
    outline: '#1a1d24',
  },
  {
    id: MAT_MOSS,
    name: 'Lichen Cuff',
    colors: ['#3d6e4c', '#559668', '#7ac28c', '#aae6b5'],
    outline: '#1d3826',
  },
  {
    id: MAT_AQUA,
    name: 'Aqua Crystal',
    colors: ['#168294', '#26bfd1', '#6ef0fa', '#d6feff'],
    outline: '#0d444f',
    emissive: true,
  },
  {
    id: MAT_PRISM,
    name: 'Prism Violet',
    colors: ['#6b36a8', '#9652db', '#c487ff', '#eed9ff'],
    outline: '#321852',
    emissive: true,
  },
  {
    id: MAT_COPPER,
    name: 'Ore Boots',
    colors: ['#6e412c', '#995c3f', '#bf7a56', '#e09f79'],
    outline: '#2b1810',
  },
  {
    id: MAT_SLEEP,
    name: 'Dream Mist',
    colors: ['#7580a8', '#9aa6d1', '#c7d1f2', '#eef2ff'],
    outline: '#363c59',
    emissive: true,
    noOutline: true,
  },
];

function buildStoneBody() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Basalt Core', 24, 24, 20, 12, 12, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 16) return null;
    const u = (z - 1) / 15;
    const hex = Math.max(
      Math.abs(x) * 0.95,
      Math.abs(y) * 0.95,
      (Math.abs(x) + Math.abs(y)) * 0.68,
    );
    const rad = 8.4 + Math.sin(u * Math.PI) * 1.4 - u * 0.6;
    if (hex <= rad) {
      if (z >= 14 && hex >= rad - 1.6) return { mat: MAT_MOSS };
      return { mat: MAT_STONE };
    }
    return null;
  });
  return b.build();
}

function buildCrystals() {
  const b = new VoxelVolumeBuilder(2, 'crystals', 'Crystal Crown', 22, 22, 18, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 0 || z > 15) return null;
    const uMain = z / 15;
    const mainD = Math.abs(x) + Math.abs(y);
    if (mainD <= (1 - uMain * 0.85) * 4.8) {
      return { mat: MAT_AQUA, flag: FLAG_EMISSIVE };
    }
    const uSide = z / 11;
    if (z <= 11) {
      const leftD = Math.abs(x + 4.8 - z * 0.16) + Math.abs(y - 1.2);
      if (leftD <= (1 - uSide * 0.82) * 3.4) {
        return { mat: MAT_PRISM, flag: FLAG_EMISSIVE };
      }
      const rightD = Math.abs(x - 4.6 + z * 0.15) + Math.abs(y + 1.4);
      if (rightD <= (1 - uSide * 0.82) * 3.2) {
        return { mat: MAT_AQUA, flag: FLAG_EMISSIVE };
      }
    }
    return null;
  });
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 12, 6, 6, 8);
  b.fillCapsule(0, 0, 0.5, side * 1.8, 0.9, -5.2, 2.6, 2.2, MAT_STONE);
  b.fillFn((_x, _y, z, cur) => {
    if (cur === 0) return null;
    if (z >= -0.8) return { mat: MAT_MOSS };
    if (z <= -5.2) return { mat: MAT_AQUA, flag: FLAG_EMISSIVE };
    return null;
  });
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.4, 0.9, 2.2, 3.2, 3.9, 2.4, MAT_COPPER);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildStoneBody(),
  crystals: buildCrystals(),
  leftArm: buildArm(3, 'leftArm', 'Left Fist', -1),
  rightArm: buildArm(4, 'rightArm', 'Right Fist', 1),
  leftFoot: buildFoot(5, 'leftFoot', 'Left Boot', -1),
  rightFoot: buildFoot(6, 'rightFoot', 'Right Boot', 1),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 3.9,
    sparkMat: MAT_AQUA,
    altSparkMat: MAT_PRISM,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 5.2,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 3; i++) {
      const a = time * 1.15 + (i * Math.PI * 2) / 3;
      m.particles.push({
        x: Math.cos(a) * 11,
        y: Math.sin(a) * 11,
        z: 25 + Math.sin(time * 2.4 + i) * 3.2,
        size: 1.5,
        mat: i === 1 ? MAT_PRISM : MAT_AQUA,
        emissive: true,
      });
    }
  }

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -4.2, y: m.leftFootY, z: m.leftFootZ, yaw: 0.22 },
    { partKey: 'rightFoot', x: 4.2, y: m.rightFootY, z: m.rightFootZ, yaw: -0.22 },
    {
      partKey: 'body',
      x: 0,
      y: 0,
      z: m.bodyZ,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll,
      sx: m.bodySx,
      sy: m.bodySy,
      sz: m.bodySz,
    },
    {
      partKey: 'crystals',
      x: 0,
      y: 0,
      z: m.bodyZ + (14.8 + m.accentLift * 0.5) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll,
      sz: 1 + (action === 'coding' ? Math.sin(time * 10) * 0.08 : 0),
    },
    {
      partKey: 'leftArm',
      x: -9.1 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.4 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 9.1 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.4 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.rightArmPitch,
      roll: m.rightArmRoll,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 9.2,
      centerZ: 8.2,
      eyeSpacing: 3.0,
      eyeZOffset: 0.5,
      cheekZOffset: -0.9,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#6ef0fa',
    },
    shadowRadiusX: 13.6 * m.shadowScale,
    shadowRadiusY: 6.4 * m.shadowScale,
    shadowAlpha: 0.92 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const geodite: BotSpecies = {
  id: 'geodite',
  num: '#006',
  name: 'Geodite',
  collection: 'figurines',
  role: 'Data & Systems Bot',
  accent: '#20a8ba',
  accentSoft: 'rgba(32, 168, 186, 0.14)',
  tagline: 'Basalt mineral figurine crowned with glowing crystal spires',
  description:
    'A sturdy hexagonal basalt companion wearing copper ore boots and lichen cuffs. Three faceted aqua-and-violet crystals hum atop its crown while indexing structured data.',
  signatureLabel: 'Prism Chime',
  signatureDesc: 'Resonates its crystal crown in a sparkling burst of aqua and prism shards.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 4, label: 'Base Z04' },
    { partKey: 'body', z: 10, label: 'Stone Z10' },
    { partKey: 'body', z: 15, label: 'Moss Z15' },
    { partKey: 'crystals', z: 4, label: 'Base Z04' },
    { partKey: 'crystals', z: 9, label: 'Spire Z09' },
    { partKey: 'leftArm', z: 4, label: 'Fist Z04' },
  ],
  totalSlices: 96,
  defaultYaw: 0.34,
  buildPose,
};
