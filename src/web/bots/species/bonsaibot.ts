import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_POT = 1;
const MAT_BLUE = 2;
const MAT_SOIL = 3;
const MAT_TRUNK = 4;
const MAT_LEAF = 5;
const MAT_FIREFLY = 6;
const MAT_SLEEP = 7;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_POT,
    name: 'Stoneware Pot',
    colors: ['#b5a591', '#d6c8b4', '#efe5d6', '#fffaf0'],
    outline: '#362a21',
  },
  {
    id: MAT_BLUE,
    name: 'Cobalt Glaze',
    colors: ['#4a637d', '#6885a3', '#8ca9c7', '#b8d1eb'],
    outline: '#223142',
  },
  {
    id: MAT_SOIL,
    name: 'Potting Moss',
    colors: ['#325434', '#487548', '#689962', '#8ec282'],
    outline: '#182b19',
  },
  {
    id: MAT_TRUNK,
    name: 'Bonsai Bark',
    colors: ['#472d1c', '#69442b', '#8c5e3e', '#b07b56'],
    outline: '#24150c',
  },
  {
    id: MAT_LEAF,
    name: 'Canopy Foliage',
    colors: ['#2b5e2e', '#3e8240', '#5ca854', '#8cd477'],
    outline: '#153318',
  },
  {
    id: MAT_FIREFLY,
    name: 'Garden Firefly',
    colors: ['#cf921d', '#f5c036', '#ffe473', '#fffcd1'],
    outline: '#63420a',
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

function buildPot() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Ceramic Pot', 22, 22, 14, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 11) return null;
    const r = Math.hypot(x, y);
    const u = (z - 1) / 10;
    const outerR = 7.6 + u * 1.4 + (z >= 9 ? 0.8 : 0);
    if (r > outerR) return null;

    if (z >= 10 && r < outerR - 1.8) return { mat: MAT_SOIL };
    if (z >= 3 && z <= 7 && Math.abs(x) > 4.2 && r > outerR - 1.5) {
      const pat = (Math.round(x + z) & 1) === 0;
      return { mat: pat ? MAT_BLUE : MAT_POT };
    }
    return { mat: MAT_POT };
  });
  return b.build();
}

function buildTree() {
  const b = new VoxelVolumeBuilder(2, 'tree', 'Bonsai Canopy', 30, 26, 24, 15, 13, 0);
  b.fillCapsule(0, 0, 0, -1.6, 0.3, 5.5, 2.5, 2.0, MAT_TRUNK);
  b.fillCapsule(-1.6, 0.3, 5.5, 2.2, -0.4, 11.5, 2.0, 1.5, MAT_TRUNK);
  b.fillCapsule(0.8, 0, 8.2, -6.2, 1.0, 12.2, 1.4, 1.0, MAT_TRUNK);
  b.fillCapsule(1.6, -0.2, 9.2, 6.8, -0.8, 12.0, 1.3, 1.0, MAT_TRUNK);

  b.fillEllipsoid(0.5, 0, 16.5, 8.8, 6.8, 4.4, MAT_LEAF);
  b.fillEllipsoid(-7.2, 1.2, 12.8, 5.4, 4.6, 3.0, MAT_LEAF);
  b.fillEllipsoid(7.4, -0.8, 12.6, 5.0, 4.4, 2.8, MAT_LEAF);
  b.fillEllipsoid(0, 0, 19.6, 5.4, 4.4, 2.6, MAT_LEAF);
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 10, 10, 6, 5, 5, 1);
  b.fillEllipsoid(side * 0.2, 0.6, 1.8, 2.3, 2.6, 2.0, MAT_TRUNK);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z < 0 ? { mat: 0 } : null));
  return b.build();
}

const parts = {
  body: buildPot(),
  tree: buildTree(),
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
    baseZ: 3.0,
    sparkMat: MAT_FIREFLY,
    altSparkMat: MAT_LEAF,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
    phaseOffset: 1.5,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 3; i++) {
      const a = time * 0.9 + (i * Math.PI * 2) / 3;
      const rad = 11.5 + Math.sin(time * 1.7 + i) * 2.0;
      m.particles.push({
        x: Math.cos(a) * rad,
        y: Math.sin(a) * rad,
        z: 24 + Math.sin(time * 2.3 + i * 2.1) * 4.2,
        size: 1.6,
        mat: MAT_FIREFLY,
        emissive: true,
      });
    }
  }

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -4.4, y: m.leftFootY + 1.0, z: m.leftFootZ, yaw: 0.2 },
    { partKey: 'rightFoot', x: 4.4, y: m.rightFootY + 1.0, z: m.rightFootZ, yaw: -0.2 },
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
      partKey: 'tree',
      x: 0,
      y: 0,
      z: m.bodyZ + (10.2 + m.accentLift * 0.5) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch + Math.sin(time * 1.8) * 0.03,
      roll: m.bodyRoll + Math.sin(time * 2.1) * 0.04,
      sx: 1 + (action === 'signature' ? 0.08 : 0),
      sy: 1 + (action === 'signature' ? 0.08 : 0),
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 8.8,
      centerZ: 5.5,
      eyeSpacing: 2.8,
      eyeZOffset: 0.4,
      cheekZOffset: -0.8,
      mouthZOffset: -1.0,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f58c8c',
    },
    shadowRadiusX: 14.0 * m.shadowScale,
    shadowRadiusY: 6.5 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const bonsaibot: BotSpecies = {
  id: 'bonsaibot',
  num: '#010',
  name: 'Bonsaibot',
  collection: 'desk',
  role: 'Long-Term Focus Bot',
  accent: '#4f8f4e',
  accentSoft: 'rgba(79, 143, 78, 0.14)',
  tagline: 'Painted stoneware bonsai tree buddy with golden fireflies',
  description:
    'A calm miniature bonsai rooted in a hand-glazed ceramic planter. Three golden fireflies drift around its sculpted emerald canopy while it tends long-running tasks.',
  signatureLabel: 'Zen Bloom',
  signatureDesc: 'Sways its leafy canopy gently and releases a ring of warm garden fireflies.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 4, label: 'Pot Z04' },
    { partKey: 'body', z: 10, label: 'Moss Z10' },
    { partKey: 'tree', z: 5, label: 'Trunk Z05' },
    { partKey: 'tree', z: 12, label: 'Pads Z12' },
    { partKey: 'tree', z: 17, label: 'Crown Z17' },
    { partKey: 'leftFoot', z: 2, label: 'Foot Z02' },
  ],
  totalSlices: 106,
  defaultYaw: -0.26,
  buildPose,
};
