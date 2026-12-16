import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_SHELL = 1;
const MAT_STRIPE = 2;
const MAT_WINDOW = 3;
const MAT_REEL = 4;
const MAT_SHOE = 5;
const MAT_GOLD = 6;
const MAT_SLEEP = 7;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_SHELL,
    name: 'Retro Cream',
    colors: ['#baa995', '#dbd0be', '#f2eadc', '#fffcf5'],
    outline: '#362d26',
  },
  {
    id: MAT_STRIPE,
    name: 'Coral Label',
    colors: ['#a83834', '#d95248', '#f57667', '#ffa699'],
    outline: '#421614',
  },
  {
    id: MAT_WINDOW,
    name: 'Tape Window',
    colors: ['#1c2233', '#2a334d', '#3d4a6e', '#586996'],
    outline: '#0d101a',
  },
  {
    id: MAT_REEL,
    name: 'Spool Reel',
    colors: ['#c98c1e', '#f2b830', '#ffe06e', '#fff9c4'],
    outline: '#593b0a',
    emissive: true,
  },
  {
    id: MAT_SHOE,
    name: 'Navy Sneakers',
    colors: ['#232d47', '#35456b', '#4d6394', '#6f89bf'],
    outline: '#101524',
  },
  {
    id: MAT_GOLD,
    name: 'Synth Spark',
    colors: ['#26a69a', '#4cd6c4', '#94f7e8', '#e0fffa'],
    outline: '#124a44',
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

function buildCassette() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Cassette Shell', 26, 14, 20, 13, 7, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 17 || Math.abs(x) > 10.2 || Math.abs(y) > 4.4) return null;
    const corner = Math.abs(x) > 9.0 && (z <= 2 || z >= 16);
    if (corner) return null;
    if (z >= 10 && z <= 14 && Math.abs(x) <= 7.5 && y >= 2.2) {
      return { mat: MAT_WINDOW };
    }
    if (z >= 15 && Math.abs(x) <= 8.6) return { mat: MAT_STRIPE };
    if (z >= 2 && z <= 3 && Math.abs(x) <= 7.4) return { mat: MAT_WINDOW };
    return { mat: MAT_SHELL };
  });
  return b.build();
}

function buildReel(id: number, key: string, label: string) {
  const b = new VoxelVolumeBuilder(id, key, label, 8, 6, 8, 4, 3, 4);
  b.fillFn((x, y, z) => {
    if (Math.abs(y) > 1.2) return null;
    const r = Math.hypot(x, z);
    if (r <= 2.4 && (r >= 0.9 || Math.abs(x) < 0.8 || Math.abs(z) < 0.8)) {
      return { mat: MAT_REEL, flag: FLAG_EMISSIVE };
    }
    return null;
  });
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 10, 12, 7, 5, 5, 1);
  b.fillEllipsoid(side * 0.2, 0.9, 2.0, 2.7, 3.6, 2.2, MAT_SHOE);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildCassette(),
  leftReel: buildReel(2, 'leftReel', 'Left Reel'),
  rightReel: buildReel(3, 'rightReel', 'Right Reel'),
  leftFoot: buildFoot(4, 'leftFoot', 'Left Sneaker', -1),
  rightFoot: buildFoot(5, 'rightFoot', 'Right Sneaker', 1),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 3.5,
    sparkMat: MAT_REEL,
    altSparkMat: MAT_GOLD,
    sleepMat: MAT_SLEEP,
    sparkHeight: 26,
    phaseOffset: 6.6,
  });

  const reelSpin =
    action === 'sleeping' ? 0.2 : action === 'signature' ? -14 : action === 'coding' ? 8 : 3.2;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -4.4, y: m.leftFootY, z: m.leftFootZ, yaw: 0.18 },
    { partKey: 'rightFoot', x: 4.4, y: m.rightFootY, z: m.rightFootZ, yaw: -0.18 },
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
      partKey: 'leftReel',
      x: -4.2 * m.bodySx,
      y: 4.1 * m.bodySy,
      z: m.bodyZ + 12.0 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: time * reelSpin,
    },
    {
      partKey: 'rightReel',
      x: 4.2 * m.bodySx,
      y: 4.1 * m.bodySy,
      z: m.bodyZ + 12.0 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: time * reelSpin,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 4.7,
      centerZ: 6.4,
      eyeSpacing: 3.1,
      eyeZOffset: 0.6,
      cheekZOffset: -0.8,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f57667',
    },
    shadowRadiusX: 13.8 * m.shadowScale,
    shadowRadiusY: 5.8 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const tapeling: BotSpecies = {
  id: 'tapeling',
  num: '#015',
  name: 'Tapeling',
  collection: 'desk',
  role: 'History & Replay Bot',
  accent: '#d95248',
  accentSoft: 'rgba(217, 82, 72, 0.14)',
  tagline: 'Retro cream-and-coral cassette buddy with spinning golden reels',
  description:
    'A nostalgic pocket cassette standing proudly in navy sneakers. Its dual golden spools spin smoothly as it records conversation history and rewinds back to any milestone.',
  signatureLabel: 'Rewind Jam',
  signatureDesc: 'Spins both golden tape reels in high-speed reverse with synth sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 3, label: 'Base Z03' },
    { partKey: 'body', z: 7, label: 'Label Z07' },
    { partKey: 'body', z: 12, label: 'Deck Z12' },
    { partKey: 'body', z: 16, label: 'Coral Z16' },
    { partKey: 'leftReel', z: 4, label: 'Reel Z04' },
    { partKey: 'leftFoot', z: 2, label: 'Shoe Z02' },
  ],
  totalSlices: 84,
  defaultYaw: -0.3,
  buildPose,
};
