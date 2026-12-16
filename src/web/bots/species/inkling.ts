import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_INK = 1;
const MAT_SILVER = 2;
const MAT_FEATHER = 3;
const MAT_GOLD = 4;
const MAT_NAVY = 5;
const MAT_SPARK = 6;
const MAT_SLEEP = 7;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_INK,
    name: 'Indigo Inkwell',
    colors: ['#1b234a', '#28366e', '#3a4e96', '#5870bf'],
    outline: '#0e132b',
  },
  {
    id: MAT_SILVER,
    name: 'Silver Rim',
    colors: ['#858ea3', '#abb5cc', '#d4dced', '#f5f8ff'],
    outline: '#2e3445',
  },
  {
    id: MAT_FEATHER,
    name: 'Ivory Quill',
    colors: ['#bfaa91', '#e0ccb2', '#f7ead6', '#fffaf0'],
    outline: '#423326',
  },
  {
    id: MAT_GOLD,
    name: 'Fountain Gold',
    colors: ['#a86f19', '#db9a28', '#fac74b', '#ffeb8f'],
    outline: '#3d2608',
  },
  {
    id: MAT_NAVY,
    name: 'Inky Mittens',
    colors: ['#161829', '#242740', '#363b5e', '#4f5682'],
    outline: '#0a0b14',
  },
  {
    id: MAT_SPARK,
    name: 'Ink Spark',
    colors: ['#7a42c4', '#a864f2', '#d4a6ff', '#f5e8ff'],
    outline: '#351b59',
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

function buildInkwell() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Faceted Inkwell', 22, 22, 22, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 18) return null;
    if (z >= 15 && z <= 18) {
      const r = Math.hypot(x, y);
      if (r <= 6.2 && r >= 3.2) return { mat: MAT_SILVER };
      if (r < 3.2 && z <= 16) return { mat: MAT_NAVY };
      return null;
    }
    const oct = Math.max(Math.abs(x), Math.abs(y), (Math.abs(x) + Math.abs(y)) * 0.72);
    const u = (z - 1) / 14;
    const rad = 8.4 - u * 1.6 + Math.sin(u * Math.PI) * 0.8;
    if (oct <= rad) {
      if (z === 14 && oct > rad - 1.2) return { mat: MAT_GOLD };
      return { mat: MAT_INK };
    }
    return null;
  });
  return b.build();
}

function buildQuill() {
  const b = new VoxelVolumeBuilder(2, 'quill', 'Golden Quill', 20, 14, 24, 8, 7, 0);
  b.fillCapsule(0, 0, 0, 4.5, -1.0, 18.5, 1.0, 0.7, MAT_GOLD);
  b.fillFn((x, y, z) => {
    if (z < 5 || z > 21) return null;
    const u = (z - 5) / 16;
    const cx = 1.2 + u * 4.4 + Math.sin(u * Math.PI) * 1.4;
    const cy = -u * 1.1;
    const widthX = Math.sin(u * Math.PI) * 4.2 + 0.6;
    const thickY = 1.5;
    if (Math.abs(x - cx) <= widthX && Math.abs(y - cy) <= thickY) {
      if (u > 0.72) return { mat: MAT_GOLD };
      return { mat: MAT_FEATHER };
    }
    return null;
  });
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 12, 6, 6, 8);
  b.fillCapsule(0, 0, 0.5, side * 1.8, 1.0, -5.2, 2.4, 2.0, MAT_NAVY);
  b.fillFn((_x, _y, z, cur) =>
    cur !== 0 && z <= -5.2 ? { mat: MAT_GOLD, flag: FLAG_EMISSIVE } : null,
  );
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.3, 0.9, 2.1, 3.0, 3.8, 2.3, MAT_NAVY);
  b.fillFn((_x, y, z, cur) => {
    if (cur === 0) return null;
    if (z < 0) return { mat: 0 };
    if (y > 3.2 && z <= 1.8) return { mat: MAT_SILVER };
    return null;
  });
  return b.build();
}

const parts = {
  body: buildInkwell(),
  quill: buildQuill(),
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
    baseZ: 3.8,
    sparkMat: MAT_SPARK,
    altSparkMat: MAT_GOLD,
    sleepMat: MAT_SLEEP,
    sparkHeight: 32,
    phaseOffset: 4.0,
  });

  const quillSway =
    action === 'coding' || action === 'talking'
      ? Math.sin(time * 11) * 0.24
      : Math.sin(time * 2.4) * 0.08;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -3.9, y: m.leftFootY, z: m.leftFootZ, yaw: 0.22 },
    { partKey: 'rightFoot', x: 3.9, y: m.rightFootY, z: m.rightFootZ, yaw: -0.22 },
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
      partKey: 'quill',
      x: 0.5,
      y: -0.5,
      z: m.bodyZ + (15.5 + m.accentLift * 0.6) * m.bodySz,
      yaw: m.bodyYaw + Math.sin(time * 2.1) * 0.12,
      pitch: m.bodyPitch + quillSway * 0.6,
      roll: m.bodyRoll + quillSway,
    },
    {
      partKey: 'leftArm',
      x: -8.6 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.4 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 8.6 * m.bodySx,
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
      surfaceRadius: 8.8,
      centerZ: 7.8,
      eyeSpacing: 2.9,
      eyeZOffset: 0.6,
      cheekZOffset: -0.8,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#e8a8ff',
      eyeColor: '#fff5d6',
      mouthColor: '#ffe08a',
    },
    shadowRadiusX: 13.0 * m.shadowScale,
    shadowRadiusY: 6.2 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const inkling: BotSpecies = {
  id: 'inkling',
  num: '#005',
  name: 'Inkling',
  collection: 'figurines',
  role: 'Writing & Docs Bot',
  accent: '#4a60b8',
  accentSoft: 'rgba(74, 96, 184, 0.14)',
  tagline: 'Faceted indigo inkwell spirit crowned with a golden quill',
  description:
    'A crisp eight-sided inkwell buddy with a brushed-silver collar and gold-nibbed mittens. Its oversized ivory feather quill bobs along with every draft and flourishes on finished docs.',
  signatureLabel: 'Quill Flourish',
  signatureDesc: 'Swishes its golden quill in a sweeping arc and scatters violet ink sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 3, label: 'Base Z03' },
    { partKey: 'body', z: 9, label: 'Facet Z09' },
    { partKey: 'body', z: 16, label: 'Neck Z16' },
    { partKey: 'quill', z: 8, label: 'Plume Z08' },
    { partKey: 'quill', z: 16, label: 'Tip Z16' },
    { partKey: 'leftArm', z: 4, label: 'Nib Z04' },
  ],
  totalSlices: 102,
  defaultYaw: -0.28,
  buildPose,
};
