import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_CLOUD = 1;
const MAT_CLOUD_TOP = 2;
const MAT_CORAL = 3;
const MAT_EARCUP = 4;
const MAT_STAR = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_CLOUD,
    name: 'Sky Fluff',
    colors: ['#69a8db', '#8ec7f2', '#bce2ff', '#eaf7ff'],
    outline: '#1f4166',
  },
  {
    id: MAT_CLOUD_TOP,
    name: 'Cloud Crown',
    colors: ['#a8d1f0', '#cfe9fc', '#edf7ff', '#ffffff'],
    outline: '#2b4d70',
  },
  {
    id: MAT_CORAL,
    name: 'Coral Band',
    colors: ['#9c322e', '#d14a43', '#f26d63', '#ff9b91'],
    outline: '#421414',
  },
  {
    id: MAT_EARCUP,
    name: 'Studio Cup',
    colors: ['#2b262e', '#453c4a', '#635669', '#87768f'],
    outline: '#141117',
  },
  {
    id: MAT_STAR,
    name: 'Wish Star',
    colors: ['#d18c1d', '#f7be36', '#ffe370', '#fffbd4'],
    outline: '#69400a',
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

function buildCloud() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Cloud Puff', 28, 22, 22, 14, 11, 0);
  b.fillEllipsoid(0, 0, 9.5, 9.5, 7.6, 7.2, MAT_CLOUD);
  b.fillEllipsoid(-7.2, 0.2, 7.6, 5.4, 5.2, 5.0, MAT_CLOUD);
  b.fillEllipsoid(7.2, 0.2, 7.6, 5.4, 5.2, 5.0, MAT_CLOUD);
  b.fillEllipsoid(-4.2, -0.5, 5.2, 5.2, 4.8, 3.8, MAT_CLOUD);
  b.fillEllipsoid(4.2, -0.5, 5.2, 5.2, 4.8, 3.8, MAT_CLOUD);
  b.fillEllipsoid(0, -0.4, 14.8, 6.4, 5.4, 4.8, MAT_CLOUD_TOP);
  b.fillEllipsoid(-4.4, 0, 12.8, 4.6, 4.4, 3.8, MAT_CLOUD_TOP);
  b.fillEllipsoid(4.4, 0, 12.8, 4.6, 4.4, 3.8, MAT_CLOUD_TOP);
  return b.build();
}

function buildHeadphones() {
  const b = new VoxelVolumeBuilder(2, 'headphones', 'Coral Headphones', 30, 16, 24, 15, 8, 0);
  b.fillFn((x, y, z) => {
    if (Math.abs(y) > 2.2) return null;
    const rad = Math.hypot(x * 0.92, z - 11.2);
    if (rad <= 11.4 && rad >= 9.0 && z >= 11.0) {
      return { mat: MAT_CORAL };
    }
    return null;
  });
  b.fillEllipsoid(-10.8, 0.2, 10.6, 2.8, 3.6, 3.8, MAT_CORAL);
  b.fillEllipsoid(10.8, 0.2, 10.6, 2.8, 3.6, 3.8, MAT_CORAL);
  b.fillEllipsoid(-12.2, 0.2, 10.6, 1.5, 2.5, 2.8, MAT_EARCUP);
  b.fillEllipsoid(12.2, 0.2, 10.6, 1.5, 2.5, 2.8, MAT_EARCUP);
  return b.build();
}

function buildStar() {
  const b = new VoxelVolumeBuilder(3, 'star', 'Golden Star', 14, 10, 14, 7, 5, 7);
  b.fillFn((x, y, z) => {
    if (Math.abs(y) > 2.0) return null;
    const ang = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const starR = 3.2 + Math.cos(ang * 5 - Math.PI / 2) * 1.9;
    if (r <= starR) {
      return { mat: MAT_STAR, flag: FLAG_EMISSIVE };
    }
    return null;
  });
  return b.build();
}

const parts = {
  body: buildCloud(),
  headphones: buildHeadphones(),
  star: buildStar(),
};

function buildPose(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
): MonsterPose {
  const m = computeBaseMotion(action, time, actionElapsed, pokeElapsed, {
    baseZ: 5.5,
    sparkMat: MAT_STAR,
    altSparkMat: MAT_CORAL,
    sleepMat: MAT_SLEEP,
    sparkHeight: 28,
    phaseOffset: 3.8,
    floating: true,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 4; i++) {
      const a = time * 1.25 + i * 1.57;
      const rad = 13.5 + Math.sin(time * 2.2 + i) * 2.0;
      m.particles.push({
        x: Math.cos(a) * rad,
        y: Math.sin(a) * rad * 0.7,
        z: 20 + Math.sin(time * 2.8 + i * 1.7) * 5.0,
        size: i % 2 === 0 ? 1.7 : 1.2,
        mat: i === 2 ? MAT_CORAL : MAT_STAR,
        emissive: true,
      });
    }
  }

  const headBob = Math.sin(time * (action === 'talking' || action === 'coding' ? 9 : 4.2)) * 0.08;

  const partTransforms: PartTransform[] = [
    {
      partKey: 'body',
      x: 0,
      y: 0,
      z: m.bodyZ,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll + headBob,
      sx: m.bodySx,
      sy: m.bodySy,
      sz: m.bodySz,
    },
    {
      partKey: 'headphones',
      x: 0,
      y: 0,
      z: m.bodyZ + (0.6 + m.accentLift * 0.4) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: m.bodyRoll + headBob * 1.2,
    },
    {
      partKey: 'star',
      x: 0,
      y: 8.6 * m.bodySy,
      z: m.bodyZ + (5.2 + Math.sin(time * 4.2) * 0.5 + m.accentLift * 0.6) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch,
      roll: Math.sin(time * 3.5) * 0.16 + m.accentSpin,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 8.0,
      centerZ: 10.6,
      eyeSpacing: 3.1,
      eyeZOffset: 0.7,
      cheekZOffset: -0.7,
      mouthZOffset: -0.9,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f7889c',
    },
    shadowRadiusX: 14.5 * m.shadowScale,
    shadowRadiusY: 6.4 * m.shadowScale,
    shadowAlpha: 0.85 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const cloudbeat: BotSpecies = {
  id: 'cloudbeat',
  num: '#012',
  name: 'Cloudbeat',
  collection: 'desk',
  role: 'Creative & Audio Bot',
  accent: '#4a98d4',
  accentSoft: 'rgba(74, 152, 212, 0.14)',
  tagline: 'Fluffy sky-cloud spirit wearing coral headphones & hugging a star',
  description:
    'A buoyant cumulus companion wearing cozy coral studio headphones and hugging a bright golden pixel star. Bobs gently to the beat while brainstorming and composing.',
  signatureLabel: 'Star Drop',
  signatureDesc: 'Tosses its golden star skyward with a shower of twinkling rhythm sparks.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 5, label: 'Base Z05' },
    { partKey: 'body', z: 10, label: 'Fluff Z10' },
    { partKey: 'body', z: 15, label: 'Crown Z15' },
    { partKey: 'headphones', z: 11, label: 'Cups Z11' },
    { partKey: 'headphones', z: 20, label: 'Band Z20' },
    { partKey: 'star', z: 7, label: 'Star Z07' },
  ],
  totalSlices: 108,
  defaultYaw: -0.22,
  buildPose,
};
