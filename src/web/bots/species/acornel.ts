import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_NUT = 1;
const MAT_BERET = 2;
const MAT_BERET_DARK = 3;
const MAT_LEAF = 4;
const MAT_BARK = 5;
const MAT_DEW = 6;
const MAT_SLEEP = 7;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_NUT,
    name: 'Caramel Acorn',
    colors: ['#8a522a', '#b8733d', '#de9659', '#f5ba82'],
    outline: '#382010',
  },
  {
    id: MAT_BERET,
    name: 'Chestnut Cap',
    colors: ['#47281b', '#663a26', '#874f35', '#ab6a49'],
    outline: '#21110b',
  },
  {
    id: MAT_BERET_DARK,
    name: 'Knitted Ridge',
    colors: ['#331b12', '#4f2b1c', '#6e3d28', '#8c5339'],
    outline: '#1a0d08',
  },
  {
    id: MAT_LEAF,
    name: 'Emerald Sprout',
    colors: ['#2e6e38', '#44994e', '#6bc46c', '#a3eb98'],
    outline: '#17381c',
  },
  {
    id: MAT_BARK,
    name: 'Oak Boots',
    colors: ['#3b271e', '#573a2d', '#75503f', '#966b56'],
    outline: '#1c120d',
  },
  {
    id: MAT_DEW,
    name: 'Sun Dew',
    colors: ['#d49c24', '#f7c73b', '#ffea7a', '#ffffd4'],
    outline: '#69490e',
    emissive: true,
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

function buildAcornBody() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Acorn Body', 22, 22, 20, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 15) return null;
    const u = (z - 1) / 14;
    const r = Math.hypot(x, y);
    const rad = 6.2 + Math.sin(u * Math.PI * 0.85) * 3.2;
    if (r <= rad) {
      return { mat: MAT_NUT };
    }
    return null;
  });
  return b.build();
}

function buildCap() {
  const b = new VoxelVolumeBuilder(2, 'cap', 'Beret Cap', 26, 26, 18, 13, 13, 1);
  b.fillFn((x, y, z) => {
    if (z >= 0 && z <= 8) {
      const u = z / 8;
      const r = Math.hypot(x, y);
      const dome = Math.max(0, 1 - u ** 1.7) ** 0.45 * 10.8;
      if (r <= dome) {
        const hatch = (Math.round(x + z) + Math.round(y - z)) & 3;
        return { mat: hatch === 0 ? MAT_BERET_DARK : MAT_BERET };
      }
    }
    return null;
  });
  b.fillCapsule(0, 0, 7.8, 0.5, 0, 12.2, 1.1, 0.9, MAT_LEAF);
  b.fillEllipsoid(-3.2, 0.3, 12.6, 3.1, 1.8, 1.2, MAT_LEAF);
  b.fillEllipsoid(3.4, -0.3, 13.0, 3.0, 1.8, 1.2, MAT_LEAF);
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 12, 6, 6, 8);
  b.fillCapsule(0, 0, 0.5, side * 1.7, 1.0, -5.0, 2.3, 2.0, MAT_BARK);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z >= -0.8 ? { mat: MAT_LEAF } : null));
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.3, 0.9, 2.1, 3.0, 3.7, 2.3, MAT_BARK);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildAcornBody(),
  cap: buildCap(),
  leftArm: buildArm(3, 'leftArm', 'Left Mitten', -1),
  rightArm: buildArm(4, 'rightArm', 'Right Mitten', 1),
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
    baseZ: 3.7,
    sparkMat: MAT_DEW,
    altSparkMat: MAT_LEAF,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 6.1,
  });

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -3.7, y: m.leftFootY, z: m.leftFootZ, yaw: 0.22 },
    { partKey: 'rightFoot', x: 3.7, y: m.rightFootY, z: m.rightFootZ, yaw: -0.22 },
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
      partKey: 'cap',
      x: 0,
      y: 0,
      z: m.bodyZ + (13.6 + m.accentLift * 0.7) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch - 0.06,
      roll: m.bodyRoll - 0.1 + Math.sin(time * 2.2) * 0.04,
    },
    {
      partKey: 'leftArm',
      x: -8.6 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 10.8 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 8.6 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 10.8 * m.bodySz,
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
      centerZ: 7.4,
      eyeSpacing: 2.9,
      eyeZOffset: 0.6,
      cheekZOffset: -0.8,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f58c7a',
    },
    shadowRadiusX: 13.0 * m.shadowScale,
    shadowRadiusY: 6.2 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const acornel: BotSpecies = {
  id: 'acornel',
  num: '#007',
  name: 'Acornel',
  collection: 'figurines',
  role: 'Planning & Tasks Bot',
  accent: '#569c58',
  accentSoft: 'rgba(86, 156, 88, 0.14)',
  tagline: 'Woodland acorn buddy in a cross-hatched chestnut beret',
  description:
    'A cheerful oak-nut spirit wearing a textured chestnut beret and mossy mittens. Its twin emerald sprout bounces proudly as it checks off tasks one by one.',
  signatureLabel: 'Sprout Hop',
  signatureDesc: 'Bounces high on its oak boots while showering sunny golden dewdrops.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 4, label: 'Base Z04' },
    { partKey: 'body', z: 9, label: 'Nut Z09' },
    { partKey: 'cap', z: 3, label: 'Beret Z03' },
    { partKey: 'cap', z: 7, label: 'Crown Z07' },
    { partKey: 'cap', z: 13, label: 'Leaf Z13' },
    { partKey: 'leftArm', z: 4, label: 'Arm Z04' },
  ],
  totalSlices: 90,
  defaultYaw: 0.3,
  buildPose,
};
