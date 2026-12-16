import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_COPPER = 1;
const MAT_CREAM = 2;
const MAT_GOLD = 3;
const MAT_BRONZE = 4;
const MAT_TEAL = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_COPPER,
    name: 'Hammered Copper',
    colors: ['#7a3c26', '#a85434', '#cf7148', '#eb966a'],
    outline: '#2e160e',
  },
  {
    id: MAT_CREAM,
    name: 'Enamel Faceplate',
    colors: ['#b8ab96', '#d8ccb7', '#f0e6d2', '#fffaf0'],
    outline: '#362c22',
  },
  {
    id: MAT_GOLD,
    name: 'Clockwork Gold',
    colors: ['#a67119', '#d99a26', '#f7c548', '#ffea8a'],
    outline: '#3d2708',
  },
  {
    id: MAT_BRONZE,
    name: 'Dark Bronze',
    colors: ['#332722', '#4d3b32', '#695246', '#8a6f60'],
    outline: '#1c1411',
  },
  {
    id: MAT_TEAL,
    name: 'Tick Spark',
    colors: ['#1e827d', '#32b8b0', '#70ebe3', '#d4fffa'],
    outline: '#114240',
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

function buildBody() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Clockwork Torso', 24, 22, 24, 12, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 19) return null;
    const rx = 8.4;
    const ry = 7.4;
    const rz = 9.2;
    const cz = 10.0;
    const nx = Math.abs(x) / rx;
    const ny = Math.abs(y) / ry;
    const nz = Math.abs(z - cz) / rz;
    const superEllipsoid = nx ** 2.6 + ny ** 2.6 + nz ** 2.6;
    if (superEllipsoid > 1) return null;

    if (y > 4.2 && Math.abs(x) <= 6.2 && z >= 4 && z <= 14) {
      return { mat: MAT_CREAM };
    }
    if (z === 15 || z === 3) {
      return { mat: MAT_GOLD };
    }
    return { mat: MAT_COPPER };
  });

  b.fillCapsule(-4.8, 0, 18.5, -6.2, 0, 22.8, 1.3, 1.1, MAT_BRONZE);
  b.fillCapsule(4.8, 0, 18.5, 6.2, 0, 22.8, 1.3, 1.1, MAT_BRONZE);
  b.fillEllipsoid(-6.3, 0, 23.0, 2.0, 2.0, 2.0, MAT_TEAL, FLAG_EMISSIVE);
  b.fillEllipsoid(6.3, 0, 23.0, 2.0, 2.0, 2.0, MAT_GOLD, FLAG_EMISSIVE);
  return b.build();
}

function buildKey() {
  const b = new VoxelVolumeBuilder(2, 'key', 'Wind-Up Key', 18, 14, 18, 9, 2, 9);
  b.fillCapsule(0, 0, 0, 0, -5.5, 0, 1.5, 1.5, MAT_GOLD);
  b.fillFn((x, y, z) => {
    if (y > -4.5 || y < -8.0) return null;
    const d1 = Math.hypot(x - 3.6, z);
    const d2 = Math.hypot(x + 3.6, z);
    if ((d1 <= 3.6 && d1 >= 1.5) || (d2 <= 3.6 && d2 >= 1.5)) {
      return { mat: MAT_GOLD };
    }
    return null;
  });
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 12, 6, 6, 8);
  b.fillCapsule(0, 0, 0.5, side * 1.7, 1.0, -5.4, 2.3, 2.1, MAT_BRONZE);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z <= -5.2 ? { mat: MAT_GOLD } : null));
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.3, 0.9, 2.1, 3.0, 3.8, 2.3, MAT_BRONZE);
  b.fillFn((_x, y, z, cur) => {
    if (cur === 0) return null;
    if (z < 0) return { mat: 0 };
    if (y > 3.2 && z <= 1.8) return { mat: MAT_GOLD };
    return null;
  });
  return b.build();
}

const parts = {
  body: buildBody(),
  key: buildKey(),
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
    baseZ: 3.9,
    sparkMat: MAT_TEAL,
    altSparkMat: MAT_GOLD,
    sleepMat: MAT_SLEEP,
    sparkHeight: 28,
    phaseOffset: 2.3,
  });

  const keySpeed =
    action === 'sleeping' ? 0.3 : action === 'coding' ? 7.5 : action === 'signature' ? 12 : 2.6;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -4.1, y: m.leftFootY, z: m.leftFootZ, yaw: 0.18 },
    { partKey: 'rightFoot', x: 4.1, y: m.rightFootY, z: m.rightFootZ, yaw: -0.18 },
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
      partKey: 'key',
      x: 0,
      y: -7.2 * m.bodySy,
      z: m.bodyZ + 10.5 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: time * keySpeed,
    },
    {
      partKey: 'leftArm',
      x: -8.9 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.4 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 8.9 * m.bodySx,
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
      surfaceRadius: 7.8,
      centerZ: 8.8,
      eyeSpacing: 2.8,
      eyeZOffset: 0.6,
      cheekZOffset: -0.8,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f28b79',
    },
    shadowRadiusX: 13.4 * m.shadowScale,
    shadowRadiusY: 6.4 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const brassbit: BotSpecies = {
  id: 'brassbit',
  num: '#003',
  name: 'Brassbit',
  collection: 'figurines',
  role: 'Automation & Cron Bot',
  accent: '#c96c38',
  accentSoft: 'rgba(201, 108, 56, 0.14)',
  tagline: 'Vintage copper wind-up figurine with a spinning golden key',
  description:
    'A sturdy miniature automaton stamped from hammered copper with twin glowing bobble antennae. Spin it around to watch the golden wind-up key on its back whir faster during scheduled runs.',
  signatureLabel: 'Overwind Spin',
  signatureDesc: 'Winds its clockwork key to full torque and leaps in a burst of teal sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 4, label: 'Trim Z04' },
    { partKey: 'body', z: 10, label: 'Face Z10' },
    { partKey: 'body', z: 15, label: 'Band Z15' },
    { partKey: 'body', z: 22, label: 'Ears Z22' },
    { partKey: 'key', z: 9, label: 'Key Z09' },
    { partKey: 'leftArm', z: 4, label: 'Arm Z04' },
  ],
  totalSlices: 94,
  defaultYaw: -0.45,
  buildPose,
};
