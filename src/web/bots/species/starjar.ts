import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_GLASS = 1;
const MAT_CORK = 2;
const MAT_TWINE = 3;
const MAT_LEATHER = 4;
const MAT_FIREFLY = 5;
const MAT_MINT = 6;
const MAT_SLEEP = 7;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_GLASS,
    name: 'Frosted Bottle',
    colors: ['#5c879e', '#86b8cc', '#b8e1ed', '#e8fbff'],
    outline: '#233b4a',
  },
  {
    id: MAT_CORK,
    name: 'Warm Cork',
    colors: ['#7d502d', '#a87042', '#cc925c', '#e8b680'],
    outline: '#362111',
  },
  {
    id: MAT_TWINE,
    name: 'Ribbon Scarf',
    colors: ['#9e3438', '#cf4848', '#f06760', '#ff968a'],
    outline: '#421618',
  },
  {
    id: MAT_LEATHER,
    name: 'Leather Boots',
    colors: ['#3d2920', '#5e4032', '#7d5746', '#9e745e'],
    outline: '#1f1410',
  },
  {
    id: MAT_FIREFLY,
    name: 'Jar Firefly',
    colors: ['#d4971c', '#f7c536', '#ffea75', '#ffffdb'],
    outline: '#69470b',
    emissive: true,
  },
  {
    id: MAT_MINT,
    name: 'Star Spark',
    colors: ['#2b9e82', '#4fd4b0', '#96fae0', '#e0fff7'],
    outline: '#144d40',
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

function buildBottle() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Glass Bottle', 22, 22, 24, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 20) return null;
    const r = Math.hypot(x, y);
    if (z >= 15 && z <= 17 && r <= 7.2 && r >= 4.2) {
      return { mat: MAT_TWINE };
    }
    if (z >= 17 && z <= 20) {
      const neckR = z >= 19 ? 6.4 : 5.6;
      if (r <= neckR) return { mat: MAT_GLASS };
      return null;
    }
    const u = (z - 1) / 14;
    const jarR = 7.4 + Math.sin(u * Math.PI) * 1.9;
    if (r <= jarR) {
      if (z >= 4 && z <= 12 && r <= jarR - 1.5) {
        const glowDot =
          Math.hypot(x - 2.6, y - 3.0, z - 10.5) < 1.8 ||
          Math.hypot(x + 3.2, y - 2.2, z - 6.0) < 1.7;
        if (glowDot) return { mat: MAT_FIREFLY, flag: FLAG_EMISSIVE };
      }
      return { mat: MAT_GLASS };
    }
    return null;
  });
  return b.build();
}

function buildCork() {
  const b = new VoxelVolumeBuilder(2, 'cork', 'Bottle Cork', 14, 14, 10, 7, 7, 0);
  b.fillFn((x, y, z) => {
    if (z < 0 || z > 7) return null;
    const u = z / 7;
    const r = Math.hypot(x, y);
    if (r <= 4.3 + u * 1.2) {
      return { mat: MAT_CORK };
    }
    return null;
  });
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 12, 6, 6, 8);
  b.fillCapsule(0, 0, 0.5, side * 1.7, 1.0, -5.0, 2.3, 2.0, MAT_LEATHER);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z >= -0.8 ? { mat: MAT_TWINE } : null));
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.3, 0.9, 2.1, 3.0, 3.7, 2.3, MAT_LEATHER);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildBottle(),
  cork: buildCork(),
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
    sparkMat: MAT_FIREFLY,
    altSparkMat: MAT_MINT,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 3.1,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 4; i++) {
      const a = time * 1.3 + i * 1.57;
      const rad = 9.8 + Math.sin(time * 2 + i) * 2.2;
      m.particles.push({
        x: Math.cos(a) * rad,
        y: Math.sin(a) * rad,
        z: 18 + Math.sin(time * 2.6 + i * 2) * 5.5,
        size: i % 2 === 0 ? 1.6 : 1.2,
        mat: i === 3 ? MAT_MINT : MAT_FIREFLY,
        emissive: true,
      });
    }
  }

  const corkPop =
    action === 'signature' || action === 'celebrate'
      ? m.accentLift * 1.4
      : action === 'talking'
        ? m.talkOpen * 1.2
        : 0;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -3.8, y: m.leftFootY, z: m.leftFootZ, yaw: 0.2 },
    { partKey: 'rightFoot', x: 3.8, y: m.rightFootY, z: m.rightFootZ, yaw: -0.2 },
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
      partKey: 'cork',
      x: 0,
      y: 0,
      z: m.bodyZ + (19.0 + corkPop) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll + (corkPop > 0.5 ? 0.16 : 0.04),
    },
    {
      partKey: 'leftArm',
      x: -8.8 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 12.2 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 8.8 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 12.2 * m.bodySz,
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
      cheekColor: '#f58c8c',
    },
    shadowRadiusX: 13.0 * m.shadowScale,
    shadowRadiusY: 6.2 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const starjar: BotSpecies = {
  id: 'starjar',
  num: '#004',
  name: 'Starjar',
  collection: 'figurines',
  role: 'Context & Notes Bot',
  accent: '#3e92b5',
  accentSoft: 'rgba(62, 146, 181, 0.14)',
  tagline: 'Corked apothecary jar filled with swirling golden fireflies',
  description:
    'A frosted-glass bottle spirit tied with a scarlet ribbon scarf and sturdy leather boots. Collects loose ideas as glowing golden fireflies and pops its cork whenever a spark escapes.',
  signatureLabel: 'Firefly Burst',
  signatureDesc: 'Pops its cork high into the air and scatters a swirl of bright fireflies.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 4, label: 'Base Z04' },
    { partKey: 'body', z: 10, label: 'Belly Z10' },
    { partKey: 'body', z: 16, label: 'Scarf Z16' },
    { partKey: 'body', z: 19, label: 'Neck Z19' },
    { partKey: 'cork', z: 4, label: 'Cork Z04' },
    { partKey: 'leftArm', z: 4, label: 'Arm Z04' },
  ],
  totalSlices: 92,
  defaultYaw: -0.24,
  buildPose,
};
