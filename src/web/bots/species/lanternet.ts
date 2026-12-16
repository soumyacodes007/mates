import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_IRON = 1;
const MAT_PAPER = 2;
const MAT_AMBER = 3;
const MAT_CRIMSON = 4;
const MAT_GOLD = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_IRON,
    name: 'Wrought Iron',
    colors: ['#24262e', '#363a47', '#4d5366', '#6b728a'],
    outline: '#12131a',
  },
  {
    id: MAT_PAPER,
    name: 'Warm Paper',
    colors: ['#cfa36b', '#edc487', '#ffe2ab', '#fff6d9'],
    outline: '#4f3518',
    emissive: true,
  },
  {
    id: MAT_AMBER,
    name: 'Hearth Glow',
    colors: ['#cf6f1b', '#f29524', '#ffc547', '#fff0a6'],
    outline: '#5c2e0a',
    emissive: true,
  },
  {
    id: MAT_CRIMSON,
    name: 'Charm Tassel',
    colors: ['#8c2329', '#bd3338', '#e34f4d', '#ff7e75'],
    outline: '#3b0f13',
  },
  {
    id: MAT_GOLD,
    name: 'Brass Ring',
    colors: ['#a8721b', '#d99b29', '#f7c84d', '#ffec8f'],
    outline: '#3d270a',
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

function buildLanternBody() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Paper Lantern', 22, 22, 20, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 16) return null;
    const box = Math.max(Math.abs(x), Math.abs(y));
    const u = (z - 1) / 15;
    const rad = 7.4 + Math.sin(u * Math.PI) * 1.1;
    if (box > rad) return null;

    if (z <= 2 || z >= 15) return { mat: MAT_IRON };
    const corner = Math.abs(x) >= rad - 1.5 && Math.abs(y) >= rad - 1.5;
    if (corner) return { mat: MAT_IRON };
    if (z >= 6 && z <= 10 && Math.abs(x) < 4.5 && Math.abs(y) < 4.5) {
      return { mat: MAT_AMBER, flag: FLAG_EMISSIVE };
    }
    return { mat: MAT_PAPER, flag: FLAG_EMISSIVE };
  });
  return b.build();
}

function buildRoof() {
  const b = new VoxelVolumeBuilder(2, 'roof', 'Pagoda Roof', 28, 28, 12, 14, 14, 0);
  b.fillFn((x, y, z) => {
    if (z < 0 || z > 8) return null;
    const u = z / 8;
    const box = Math.max(Math.abs(x), Math.abs(y));
    const flare = (1 - u ** 1.1) * 12.2 + 1.4;
    if (box <= flare) {
      if (z === 8 && box <= 2.4) return { mat: MAT_GOLD };
      return { mat: MAT_IRON };
    }
    return null;
  });
  b.fillEllipsoid(0, 0, 9.2, 2.2, 2.2, 2.0, MAT_GOLD);
  return b.build();
}

function buildTassel() {
  const b = new VoxelVolumeBuilder(3, 'tassel', 'Charm Tassel', 8, 8, 12, 4, 4, 10);
  b.fillEllipsoid(0, 0, 0, 1.4, 1.4, 1.4, MAT_GOLD);
  b.fillCapsule(0, 0, -1, 0, 0, -7.2, 1.2, 1.9, MAT_CRIMSON);
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 12, 6, 6, 8);
  b.fillCapsule(0, 0, 0.5, side * 1.7, 1.0, -5.0, 2.3, 2.0, MAT_IRON);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z <= -5.0 ? { mat: MAT_GOLD } : null));
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.3, 0.9, 2.1, 3.0, 3.7, 2.3, MAT_IRON);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildLanternBody(),
  roof: buildRoof(),
  tassel: buildTassel(),
  leftArm: buildArm(4, 'leftArm', 'Left Mitten', -1),
  rightArm: buildArm(5, 'rightArm', 'Right Mitten', 1),
  leftFoot: buildFoot(6, 'leftFoot', 'Left Boot', -1),
  rightFoot: buildFoot(7, 'rightFoot', 'Right Boot', 1),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 3.9,
    sparkMat: MAT_AMBER,
    altSparkMat: MAT_CRIMSON,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 7.2,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 3; i++) {
      const a = time * 1.1 + (i * Math.PI * 2) / 3;
      m.particles.push({
        x: Math.cos(a) * 11.2,
        y: Math.sin(a) * 11.2,
        z: 18 + Math.sin(time * 2.2 + i) * 4.5,
        size: 1.5,
        mat: MAT_AMBER,
        emissive: true,
      });
    }
  }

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
      roll: m.bodyRoll,
      sx: m.bodySx,
      sy: m.bodySy,
      sz: m.bodySz,
    },
    {
      partKey: 'roof',
      x: 0,
      y: 0,
      z: m.bodyZ + (15.5 + m.accentLift * 0.6) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll,
    },
    {
      partKey: 'tassel',
      x: 9.8,
      y: 6.2,
      z: m.bodyZ + (15.5 + m.accentLift * 0.6) * m.bodySz,
      yaw: m.bodyYaw,
      roll: Math.sin(time * 3.1) * 0.22 + m.bodyRoll * 1.5,
    },
    {
      partKey: 'leftArm',
      x: -8.6 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.0 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 8.6 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.0 * m.bodySz,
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
      surfaceRadius: 8.7,
      centerZ: 8.4,
      eyeSpacing: 2.9,
      eyeZOffset: 0.6,
      cheekZOffset: -0.9,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f2796b',
    },
    shadowRadiusX: 13.8 * m.shadowScale,
    shadowRadiusY: 6.5 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const lanternet: BotSpecies = {
  id: 'lanternet',
  num: '#008',
  name: 'Lanternet',
  collection: 'figurines',
  role: 'Guardian & Safety Bot',
  accent: '#d97a29',
  accentSoft: 'rgba(217, 122, 41, 0.14)',
  tagline: 'Wrought-iron garden lantern with glowing amber paper & tassel',
  description:
    'A warm guardian lantern sculpted from dark wrought iron and glowing rice-paper panels beneath a wide pagoda roof. Its vermilion charm tassel sways gently as it watches over approvals.',
  signatureLabel: 'Hearth Flare',
  signatureDesc: 'Lifts its pagoda roof and sends a warm beacon wave of golden sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 2, label: 'Base Z02' },
    { partKey: 'body', z: 9, label: 'Paper Z09' },
    { partKey: 'body', z: 15, label: 'Frame Z15' },
    { partKey: 'roof', z: 2, label: 'Eaves Z02' },
    { partKey: 'roof', z: 6, label: 'Peak Z06' },
    { partKey: 'tassel', z: 5, label: 'Tassel Z05' },
  ],
  totalSlices: 100,
  defaultYaw: -0.35,
  buildPose,
};
