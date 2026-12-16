import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_MINT = 1;
const MAT_BRASS = 2;
const MAT_SHADE = 3;
const MAT_SHADE_RIB = 4;
const MAT_BULB = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_MINT,
    name: 'Vintage Mint',
    colors: ['#4b8a74', '#6bb398', '#96d9be', '#c7f5e2'],
    outline: '#1d3b31',
  },
  {
    id: MAT_BRASS,
    name: 'Warm Brass',
    colors: ['#8c5b1e', '#bd812e', '#e3ad4b', '#ffe08a'],
    outline: '#36210c',
  },
  {
    id: MAT_SHADE,
    name: 'Lamp Glow',
    colors: ['#d4942a', '#f2bd46', '#ffe078', '#fff7c4'],
    outline: '#694110',
    emissive: true,
  },
  {
    id: MAT_SHADE_RIB,
    name: 'Pleat Rib',
    colors: ['#ba7822', '#de9d35', '#f5c256', '#ffe38f'],
    outline: '#5c360c',
    emissive: true,
  },
  {
    id: MAT_BULB,
    name: 'Eureka Spark',
    colors: ['#f0b830', '#ffda59', '#fff299', '#ffffff'],
    outline: '#855a0e',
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

function buildLampBase() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Mint Base', 22, 22, 14, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 10) return null;
    const u = (z - 1) / 9;
    const r = Math.hypot(x, y);
    const domeR = Math.max(0, 1 - u ** 2.2) ** 0.45 * 8.6;
    if (r <= domeR) {
      return { mat: MAT_MINT };
    }
    return null;
  });
  b.fillEllipsoid(-3.4, 2.2, 9.6, 1.5, 1.5, 1.4, MAT_BRASS);
  return b.build();
}

function buildNeckAndShade() {
  const b = new VoxelVolumeBuilder(2, 'shade', 'Neck & Shade', 26, 22, 26, 11, 11, 0);
  b.fillCapsule(0, -0.5, 0, 5.5, -1.0, 5.5, 1.5, 1.4, MAT_MINT);
  b.fillCapsule(5.5, -1.0, 5.5, 7.6, -0.5, 14.2, 1.4, 1.3, MAT_MINT);
  b.fillCapsule(7.6, -0.5, 14.2, 4.5, 0, 21.0, 1.3, 1.3, MAT_MINT);
  b.fillCapsule(4.5, 0, 21.0, -0.5, 0.5, 21.2, 1.3, 1.4, MAT_MINT);
  b.fillEllipsoid(-0.8, 0.5, 19.6, 2.4, 2.4, 1.6, MAT_BRASS);

  b.fillFn((x, y, z) => {
    if (z < 9 || z > 19) return null;
    const dx = x + 0.8;
    const dy = y - 0.5;
    const r = Math.hypot(dx, dy);
    const u = (z - 9) / 10;
    const outerR = 7.4 - u * 3.0;
    const innerR = outerR - 1.8;
    if (r <= outerR && (r >= innerR || z === 19)) {
      const ang = Math.atan2(dy, dx);
      const pleat = Math.sin(ang * 8) > 0.35;
      return { mat: pleat ? MAT_SHADE_RIB : MAT_SHADE, flag: FLAG_EMISSIVE };
    }
    if (z >= 10 && z <= 13 && r <= 2.4) {
      return { mat: MAT_BULB, flag: FLAG_EMISSIVE };
    }
    return null;
  });
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 8, 10, 6, 4, 5, 1);
  b.fillEllipsoid(side * 0.2, 0.4, 1.6, 2.1, 2.5, 1.8, MAT_BRASS);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildLampBase(),
  shade: buildNeckAndShade(),
  leftFoot: buildFoot(3, 'leftFoot', 'Left Brass Foot', -1),
  rightFoot: buildFoot(4, 'rightFoot', 'Right Brass Foot', 1),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 2.8,
    sparkMat: MAT_BULB,
    altSparkMat: MAT_SHADE,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 2.7,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 3; i++) {
      const a = time * 1.4 + (i * Math.PI * 2) / 3;
      m.particles.push({
        x: -1 + Math.cos(a) * 8.5,
        y: 0.5 + Math.sin(a) * 8.5,
        z: 20 + Math.sin(time * 2.8 + i) * 3.0,
        size: 1.5,
        mat: MAT_BULB,
        emissive: true,
      });
    }
  }

  const shadePitch =
    action === 'sleeping'
      ? 0.24
      : action === 'searching'
        ? -0.14 + Math.sin(time * 3.2) * 0.1
        : Math.sin(time * 2.2) * 0.05;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -5.4, y: m.leftFootY + 1.4, z: m.leftFootZ, yaw: 0.25 },
    { partKey: 'rightFoot', x: 5.4, y: m.rightFootY + 1.4, z: m.rightFootZ, yaw: -0.25 },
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
      partKey: 'shade',
      x: 0,
      y: 0,
      z: m.bodyZ + (8.8 + m.accentLift * 0.6) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch + shadePitch,
      roll: m.bodyRoll + Math.sin(time * 2.5) * 0.05,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 8.6,
      centerZ: 4.5,
      eyeSpacing: 2.9,
      eyeZOffset: 0.5,
      cheekZOffset: -0.8,
      mouthZOffset: -1.0,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f58c90',
    },
    shadowRadiusX: 13.6 * m.shadowScale,
    shadowRadiusY: 6.4 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const lampy: BotSpecies = {
  id: 'lampy',
  num: '#011',
  name: 'Lampy',
  collection: 'desk',
  role: 'Debugger & Inspector Bot',
  accent: '#4da387',
  accentSoft: 'rgba(77, 163, 135, 0.14)',
  tagline: 'Mint vintage desk lamp with a glowing pleated yellow shade',
  description:
    'A pastel-mint enamel desk lamp resting on tiny brass feet with a curved goose-neck stem. Tilts its glowing yellow pleated shade over tricky bugs until a bright eureka spark hits.',
  signatureLabel: 'Eureka Flash',
  signatureDesc: 'Bobs its glowing shade overhead and flashes a halo of golden light sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 3, label: 'Base Z03' },
    { partKey: 'body', z: 8, label: 'Switch Z08' },
    { partKey: 'shade', z: 6, label: 'Stem Z06' },
    { partKey: 'shade', z: 12, label: 'Pleats Z12' },
    { partKey: 'shade', z: 17, label: 'Shade Z17' },
    { partKey: 'shade', z: 21, label: 'Arch Z21' },
  ],
  totalSlices: 102,
  defaultYaw: -0.25,
  buildPose,
};
