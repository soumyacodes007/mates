import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_CREAM = 1;
const MAT_GLAZE = 2;
const MAT_COCOA = 3;
const MAT_FOAM = 4;
const MAT_STEAM = 5;
const MAT_GOLD = 6;
const MAT_SLEEP = 7;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_CREAM,
    name: 'Ceramic Cream',
    colors: ['#c2a788', '#e0c6a4', '#f7e4c8', '#fff7eb'],
    outline: '#362218',
  },
  {
    id: MAT_GLAZE,
    name: 'Terracotta Glaze',
    colors: ['#873822', '#b84f2e', '#db6c42', '#f29063'],
    outline: '#38180f',
  },
  {
    id: MAT_COCOA,
    name: 'Espresso Feet',
    colors: ['#3d2116', '#5e3422', '#824b33', '#a6684b'],
    outline: '#1f100a',
  },
  {
    id: MAT_FOAM,
    name: 'Latte Crema',
    colors: ['#d6c5b2', '#ede0d1', '#faf3eb', '#ffffff'],
    outline: '#695749',
  },
  {
    id: MAT_STEAM,
    name: 'Bunny Steam',
    colors: ['#d9cfc5', '#ebe4dc', '#f7f3ee', '#ffffff'],
    outline: '#96877a',
    emissive: true,
  },
  {
    id: MAT_GOLD,
    name: 'Bean Spark',
    colors: ['#c9881c', '#f2b430', '#ffe06b', '#fff8c4'],
    outline: '#5e3c0a',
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

function buildCup() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Espresso Mug', 28, 22, 20, 12, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 16) return null;
    const r = Math.hypot(x, y);
    const u = (z - 1) / 15;
    const outerR = 7.4 + u * 2.2 + Math.sin(u * Math.PI) * 1.1;

    if (z >= 14 && z <= 16) {
      if (r <= outerR && r >= outerR - 2.1) return { mat: MAT_GLAZE };
      if (r < outerR - 2.1 && z <= 15) return { mat: MAT_FOAM };
      return null;
    }

    if (r <= outerR) {
      if (z >= 11) return { mat: MAT_GLAZE };
      return { mat: MAT_CREAM };
    }
    return null;
  });

  b.fillFn((x, y, z) => {
    if (x < 8 || x > 14 || Math.abs(y) > 2.2 || z < 5 || z > 14) return null;
    const hx = x - 9.2;
    const hz = z - 9.5;
    const ring = Math.hypot(hx * 0.9, hz * 0.85);
    if (ring <= 4.3 && ring >= 2.1 && hx >= -0.5) {
      return { mat: MAT_GLAZE };
    }
    return null;
  });

  return b.build();
}

function buildSteamBunny() {
  const b = new VoxelVolumeBuilder(2, 'steam', 'Bunny Steam', 18, 16, 18, 9, 8, 0);
  b.fillEllipsoid(0, 0, 2.5, 4.8, 3.8, 2.6, MAT_STEAM, FLAG_EMISSIVE);
  b.fillEllipsoid(0, 0, 6.2, 3.8, 3.2, 3.2, MAT_STEAM, FLAG_EMISSIVE);
  b.fillCapsule(-1.8, 0, 8.2, -3.2, 0.2, 13.6, 1.8, 1.5, MAT_STEAM, FLAG_EMISSIVE);
  b.fillCapsule(1.8, 0, 8.2, 3.1, -0.2, 13.0, 1.8, 1.5, MAT_STEAM, FLAG_EMISSIVE);
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 10, 12, 8, 5, 5, 1);
  b.fillEllipsoid(side * 0.2, 0.8, 2.0, 2.8, 3.4, 2.3, MAT_COCOA);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildCup(),
  steam: buildSteamBunny(),
  leftFoot: buildFoot(3, 'leftFoot', 'Left Foot', -1),
  rightFoot: buildFoot(4, 'rightFoot', 'Right Foot', 1),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 3.4,
    sparkMat: MAT_GOLD,
    altSparkMat: MAT_STEAM,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 0.4,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 2; i++) {
      const phase = (time * 0.8 + i * 0.5) % 1;
      m.particles.push({
        x: Math.sin(time * 2.5 + i * 3) * 3.0,
        y: Math.cos(time * 2.0 + i) * 2.0,
        z: 30 + phase * 9,
        size: 1.6 - phase * 0.5,
        mat: MAT_STEAM,
        emissive: true,
        noOutline: true,
      });
    }
  }

  const steamScaleZ =
    action === 'sleeping'
      ? 0.65
      : action === 'coding'
        ? 1.18 + Math.sin(time * 12) * 0.12
        : 1 + Math.sin(time * 3.2) * 0.08;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -3.4, y: m.leftFootY, z: m.leftFootZ, yaw: 0.16 },
    { partKey: 'rightFoot', x: 3.4, y: m.rightFootY, z: m.rightFootZ, yaw: -0.16 },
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
      partKey: 'steam',
      x: 0,
      y: 0,
      z: m.bodyZ + (14.4 + Math.sin(time * 2.6) * 0.7 + m.accentLift * 0.8) * m.bodySz,
      yaw: m.bodyYaw + Math.sin(time * 1.9) * 0.16,
      pitch: m.bodyPitch,
      roll: m.bodyRoll + Math.sin(time * 2.8) * 0.1,
      sz: steamScaleZ,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 9.4,
      centerZ: 7.4,
      eyeSpacing: 3.1,
      eyeZOffset: 0.5,
      cheekZOffset: -0.9,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f58484',
    },
    shadowRadiusX: 13.0 * m.shadowScale,
    shadowRadiusY: 6.2 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const espressling: BotSpecies = {
  id: 'espressling',
  num: '#009',
  name: 'Espressling',
  collection: 'desk',
  role: 'Fast Reply Bot',
  accent: '#cc5d35',
  accentSoft: 'rgba(204, 93, 53, 0.14)',
  tagline: 'Warm terracotta-rimmed espresso cup with bunny-ear steam',
  description:
    'A freshly pulled studio-ceramic espresso cup on stubby cocoa feet. Its fluffy bunny-ear steam curls higher whenever it races through fast replies and quick edits.',
  signatureLabel: 'Double Shot',
  signatureDesc: 'Bobs with caffeinated energy and puffs a cloud of warm golden crema sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 4, label: 'Base Z04' },
    { partKey: 'body', z: 10, label: 'Handle Z10' },
    { partKey: 'body', z: 14, label: 'Crema Z14' },
    { partKey: 'steam', z: 5, label: 'Puff Z05' },
    { partKey: 'steam', z: 12, label: 'Ears Z12' },
    { partKey: 'leftFoot', z: 2, label: 'Foot Z02' },
  ],
  totalSlices: 86,
  defaultYaw: -0.34,
  buildPose,
};
