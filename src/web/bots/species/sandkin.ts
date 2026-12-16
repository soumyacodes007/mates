import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_BRASS = 1;
const MAT_GLASS = 2;
const MAT_SAND = 3;
const MAT_DARK = 4;
const MAT_SPARK = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_BRASS,
    name: 'Polished Brass',
    colors: ['#8a5a1b', '#bd812a', '#e3ad44', '#ffe082'],
    outline: '#362109',
  },
  {
    id: MAT_GLASS,
    name: 'Clear Glass',
    colors: ['#7a9eb5', '#a6cbe0', '#d4eefc', '#f5fcff'],
    outline: '#2b4454',
  },
  {
    id: MAT_SAND,
    name: 'Golden Sand',
    colors: ['#cf841b', '#f2ad2e', '#ffd659', '#fff4ad'],
    outline: '#5e390a',
    emissive: true,
  },
  {
    id: MAT_DARK,
    name: 'Bronze Boots',
    colors: ['#332720', '#4f3c30', '#6e5444', '#8f715c'],
    outline: '#1a130f',
  },
  {
    id: MAT_SPARK,
    name: 'Chrono Spark',
    colors: ['#268fa8', '#42c4de', '#8cf0ff', '#e0fcff'],
    outline: '#114452',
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

function buildHourglass() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Hourglass Frame', 22, 22, 24, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 22) return null;
    const r = Math.hypot(x, y);

    if (z <= 3 || z >= 20) {
      if (r <= 9.2) return { mat: MAT_BRASS };
      return null;
    }

    const pillar =
      Math.hypot(x - 7.4, y - 0) <= 1.2 ||
      Math.hypot(x + 7.4, y - 0) <= 1.2 ||
      Math.hypot(x, y - 7.4) <= 1.2 ||
      Math.hypot(x, y + 7.4) <= 1.2;
    if (pillar) return { mat: MAT_BRASS };

    const waist = Math.abs(z - 12.0) / 8.0;
    const bulbR = 2.4 + waist ** 0.72 * 5.4;
    if (r <= bulbR) {
      if (z <= 9 && r <= bulbR - 0.6) {
        return { mat: MAT_SAND, flag: FLAG_EMISSIVE };
      }
      if (z >= 15 && z <= 18 && r <= bulbR - 1.4) {
        return { mat: MAT_SAND, flag: FLAG_EMISSIVE };
      }
      return { mat: MAT_GLASS };
    }
    return null;
  });
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 10, 12, 7, 5, 5, 1);
  b.fillEllipsoid(side * 0.2, 0.8, 1.9, 2.7, 3.4, 2.1, MAT_DARK);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildHourglass(),
  leftFoot: buildFoot(2, 'leftFoot', 'Left Boot', -1),
  rightFoot: buildFoot(3, 'rightFoot', 'Right Boot', 1),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 3.4,
    sparkMat: MAT_SAND,
    altSparkMat: MAT_SPARK,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 7.7,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 3; i++) {
      const drop = (time * 1.6 + i * 0.33) % 1;
      m.particles.push({
        x: Math.sin(time * 4 + i) * 0.4,
        y: 0,
        z: m.bodyZ + 15.5 - drop * 7.0,
        size: 1.4,
        mat: MAT_SAND,
        emissive: true,
        noOutline: true,
      });
    }
  }

  const flipRoll =
    action === 'signature'
      ? Math.sin(Math.min(1, (actionElapsed % 1.85) / 1.05) * Math.PI) * Math.PI
      : m.bodyRoll;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -3.9, y: m.leftFootY, z: m.leftFootZ, yaw: 0.2 },
    { partKey: 'rightFoot', x: 3.9, y: m.rightFootY, z: m.rightFootZ, yaw: -0.2 },
    {
      partKey: 'body',
      x: 0,
      y: 0,
      z: m.bodyZ,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: flipRoll,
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
      surfaceRadius: 7.4,
      centerZ: 7.2,
      eyeSpacing: 2.6,
      eyeZOffset: 0.5,
      cheekZOffset: -0.8,
      mouthZOffset: -1.0,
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

export const sandkin: BotSpecies = {
  id: 'sandkin',
  num: '#016',
  name: 'Sandkin',
  collection: 'desk',
  role: 'Scheduler & Timer Bot',
  accent: '#d49024',
  accentSoft: 'rgba(212, 144, 36, 0.14)',
  tagline: 'Polished brass hourglass figurine with trickling golden sand',
  description:
    'A miniature desk hourglass framed in polished brass pillars and clear glass bulbs. Golden sand grains trickle steadily inside while it tracks schedules and countdowns.',
  signatureLabel: 'Time Flip',
  signatureDesc: 'Leaps up and flips head-over-heels to reset its shimmering golden sand.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 2, label: 'Cap Z02' },
    { partKey: 'body', z: 7, label: 'Sand Z07' },
    { partKey: 'body', z: 12, label: 'Waist Z12' },
    { partKey: 'body', z: 17, label: 'Bulb Z17' },
    { partKey: 'body', z: 21, label: 'Top Z21' },
    { partKey: 'leftFoot', z: 2, label: 'Boot Z02' },
  ],
  totalSlices: 92,
  defaultYaw: -0.36,
  buildPose,
};
