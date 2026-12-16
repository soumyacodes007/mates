import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_CAP = 1;
const MAT_TOP = 2;
const MAT_RGB = 3;
const MAT_STEM = 4;
const MAT_CYAN = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_CAP,
    name: 'Aqua Keycap',
    colors: ['#267d80', '#38a8ab', '#5cd4d6', '#9cf2f2'],
    outline: '#123b3d',
  },
  {
    id: MAT_TOP,
    name: 'Key Dish',
    colors: ['#45a3a6', '#67c9cc', '#94e8eb', '#cffcfc'],
    outline: '#1a474a',
  },
  {
    id: MAT_RGB,
    name: 'Neon Rim',
    colors: ['#b52b8c', '#e642b2', '#ff75d6', '#ffc7ef'],
    outline: '#541241',
    emissive: true,
  },
  {
    id: MAT_STEM,
    name: 'Switch Boots',
    colors: ['#243342', '#384f66', '#52708f', '#7596b8'],
    outline: '#111921',
  },
  {
    id: MAT_CYAN,
    name: 'Click Spark',
    colors: ['#25a3c4', '#4cd6f5', '#9cf0ff', '#e3fbff'],
    outline: '#124959',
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

function buildKeycap() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Mechanical Keycap', 24, 24, 18, 12, 12, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 14) return null;
    const u = (z - 1) / 13;
    const half = 10.2 - u * 3.1;
    const corner = Math.max(Math.abs(x), Math.abs(y), (Math.abs(x) + Math.abs(y)) * 0.78);
    if (Math.abs(x) <= half && Math.abs(y) <= half && corner <= half + 1.4) {
      if (z <= 2 && (Math.abs(x) >= half - 1.5 || Math.abs(y) >= half - 1.5)) {
        return { mat: MAT_RGB, flag: FLAG_EMISSIVE };
      }
      if (z >= 13) return { mat: MAT_TOP };
      return { mat: MAT_CAP };
    }
    return null;
  });
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 10, 12, 6, 5, 5, 1);
  b.fillEllipsoid(side * 0.2, 0.7, 1.8, 2.5, 3.0, 2.0, MAT_STEM);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildKeycap(),
  leftFoot: buildFoot(2, 'leftFoot', 'Left Switch', -1),
  rightFoot: buildFoot(3, 'rightFoot', 'Right Switch', 1),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 3.4,
    sparkMat: MAT_RGB,
    altSparkMat: MAT_CYAN,
    sleepMat: MAT_SLEEP,
    sparkHeight: 24,
    phaseOffset: 5.8,
  });

  const pressDown = action === 'coding' ? Math.max(0, Math.sin(time * 16)) * -2.2 : 0;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -4.2, y: m.leftFootY, z: m.leftFootZ, yaw: 0.15 },
    { partKey: 'rightFoot', x: 4.2, y: m.rightFootY, z: m.rightFootZ, yaw: -0.15 },
    {
      partKey: 'body',
      x: 0,
      y: 0,
      z: m.bodyZ + pressDown,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll,
      sx: m.bodySx,
      sy: m.bodySy,
      sz: m.bodySz,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 9.0,
      centerZ: 6.4,
      eyeSpacing: 3.0,
      eyeZOffset: 0.5,
      cheekZOffset: -0.8,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#ff75d6',
    },
    shadowRadiusX: 14.0 * m.shadowScale,
    shadowRadiusY: 6.8 * m.shadowScale,
    shadowAlpha: 0.92 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const keycapling: BotSpecies = {
  id: 'keycapling',
  num: '#014',
  name: 'Keycapling',
  collection: 'desk',
  role: 'Code Execution Bot',
  accent: '#28a8ab',
  accentSoft: 'rgba(40, 168, 171, 0.14)',
  tagline: 'Translucent-aqua mechanical keycap with neon RGB underglow',
  description:
    'A sculpted tactile keycap figurine glowing with a crisp magenta RGB skirt. Presses down with a satisfying tactile thock whenever running commands and springs skyward on green builds.',
  signatureLabel: 'Clack Jump',
  signatureDesc: 'Presses down like a tactile switch, then springs upward in neon sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 2, label: 'RGB Z02' },
    { partKey: 'body', z: 6, label: 'Slope Z06' },
    { partKey: 'body', z: 10, label: 'Bevel Z10' },
    { partKey: 'body', z: 13, label: 'Dish Z13' },
    { partKey: 'leftFoot', z: 2, label: 'Stem Z02' },
  ],
  totalSlices: 76,
  defaultYaw: -0.42,
  buildPose,
};
