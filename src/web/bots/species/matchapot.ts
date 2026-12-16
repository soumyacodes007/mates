import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_CELADON = 1;
const MAT_TRIM = 2;
const MAT_BAMBOO = 3;
const MAT_STEAM = 4;
const MAT_LEAF = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_CELADON,
    name: 'Celadon Glaze',
    colors: ['#56826e', '#78ad93', '#a3d4ba', '#d4f5e2'],
    outline: '#22382e',
  },
  {
    id: MAT_TRIM,
    name: 'Porcelain Rim',
    colors: ['#b5aa98', '#d6cbb8', '#efe6d5', '#fffcf5'],
    outline: '#3b3329',
  },
  {
    id: MAT_BAMBOO,
    name: 'Woven Bamboo',
    colors: ['#6e4a24', '#996a35', '#bf8c4d', '#e3b574'],
    outline: '#2e1d0d',
  },
  {
    id: MAT_STEAM,
    name: 'Jasmine Steam',
    colors: ['#cfe0d6', '#e6f2eb', '#f5fcf8', '#ffffff'],
    outline: '#738c7e',
    emissive: true,
  },
  {
    id: MAT_LEAF,
    name: 'Matcha Spark',
    colors: ['#4d9938', '#74c953', '#aaf27e', '#e3ffcf'],
    outline: '#224a18',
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

function buildTeapot() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Celadon Pot', 28, 22, 18, 14, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 14) return null;
    const u = (z - 1) / 13;
    const r = Math.hypot(x, y);
    const belly = 7.2 + Math.sin(u * Math.PI) * 2.8;
    if (r <= belly) {
      if (z === 14 || z === 1) return { mat: MAT_TRIM };
      return { mat: MAT_CELADON };
    }
    return null;
  });
  b.fillCapsule(-7.5, 0, 6.0, -12.6, 0, 12.6, 2.2, 1.4, MAT_CELADON);
  b.fillFn((x, y, z) => {
    if (x < 7 || x > 13 || Math.abs(y) > 2.0 || z < 4 || z > 13) return null;
    const d = Math.hypot((x - 8.2) * 0.9, (z - 8.5) * 0.85);
    if (d <= 4.3 && d >= 2.2 && x >= 7.5) return { mat: MAT_BAMBOO };
    return null;
  });
  return b.build();
}

function buildLid() {
  const b = new VoxelVolumeBuilder(2, 'lid', 'Teapot Lid', 18, 18, 10, 9, 9, 0);
  b.fillFn((x, y, z) => {
    if (z < 0 || z > 4) return null;
    const u = z / 4;
    const r = Math.hypot(x, y);
    if (r <= (1 - u ** 1.6) ** 0.45 * 7.6) return { mat: MAT_CELADON };
    return null;
  });
  b.fillEllipsoid(0, 0, 5.4, 2.1, 2.1, 1.9, MAT_TRIM);
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 10, 12, 6, 5, 5, 1);
  b.fillEllipsoid(side * 0.2, 0.7, 1.8, 2.6, 3.2, 2.0, MAT_BAMBOO);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildTeapot(),
  lid: buildLid(),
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
    baseZ: 3.2,
    sparkMat: MAT_STEAM,
    altSparkMat: MAT_LEAF,
    sleepMat: MAT_SLEEP,
    sparkHeight: 26,
    phaseOffset: 4.9,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 3; i++) {
      const phase = (time * 0.95 + i * 0.33) % 1;
      m.particles.push({
        x: -12.8 - phase * 4.0,
        y: Math.sin(time * 3 + i) * 1.5,
        z: 16 + phase * 11,
        size: 1.8 - phase * 0.6,
        mat: MAT_STEAM,
        emissive: true,
        noOutline: true,
      });
    }
  }

  const rattle =
    action === 'talking' || action === 'coding' || action === 'signature'
      ? Math.abs(Math.sin(time * 14)) * 1.8 + m.accentLift * 0.9
      : m.accentLift * 0.8;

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
      partKey: 'lid',
      x: 0,
      y: 0,
      z: m.bodyZ + (13.8 + rattle) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll + (rattle > 0.6 ? Math.sin(time * 20) * 0.16 : 0),
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 9.8,
      centerZ: 7.4,
      eyeSpacing: 3.1,
      eyeZOffset: 0.5,
      cheekZOffset: -0.9,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f58c8c',
    },
    shadowRadiusX: 13.8 * m.shadowScale,
    shadowRadiusY: 6.4 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const matchapot: BotSpecies = {
  id: 'matchapot',
  num: '#013',
  name: 'Matchapot',
  collection: 'desk',
  role: 'Summary & Digest Bot',
  accent: '#599c7d',
  accentSoft: 'rgba(89, 156, 125, 0.14)',
  tagline: 'Glazed celadon teapot buddy with a rattling lid & jasmine steam',
  description:
    'A plump celadon teapot figurine with a woven bamboo handle and warm porcelain trim. Gently steams while steeping long threads and rattles its lid when your digest is ready.',
  signatureLabel: 'Kettle Whistle',
  signatureDesc: 'Pops its porcelain lid up with a cheerful puff of jasmine steam.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 4, label: 'Base Z04' },
    { partKey: 'body', z: 8, label: 'Spout Z08' },
    { partKey: 'body', z: 12, label: 'Rim Z12' },
    { partKey: 'lid', z: 2, label: 'Lid Z02' },
    { partKey: 'lid', z: 5, label: 'Knob Z05' },
    { partKey: 'leftFoot', z: 2, label: 'Foot Z02' },
  ],
  totalSlices: 88,
  defaultYaw: 0.28,
  buildPose,
};
