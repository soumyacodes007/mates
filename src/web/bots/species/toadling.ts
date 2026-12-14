import type { BotAction, BotSpecies, MaterialRamp, MonsterPose, PartTransform } from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder, hash3 } from '../engine/voxel-builder.ts';

const MAT_STEM = 1;
const MAT_CAP = 2;
const MAT_SPOT = 3;
const MAT_GILL = 4;
const MAT_MOSS = 5;
const MAT_WOOD = 6;
const MAT_SPORE = 7;
const MAT_MINT = 8;
const MAT_SLEEP = 9;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_STEM,
    name: 'Cream Stem',
    colors: ['#b59c80', '#d6c1a7', '#f0e2cc', '#fff7ea'],
    outline: '#35261e',
  },
  {
    id: MAT_CAP,
    name: 'Amethyst Cap',
    colors: ['#3d2466', '#5a3591', '#7c4ec2', '#a578eb'],
    outline: '#211238',
  },
  {
    id: MAT_SPOT,
    name: 'Bio-Mint Spot',
    colors: ['#268c7d', '#3ec4ae', '#7ef2dc', '#d4fffa'],
    outline: '#174740',
    emissive: true,
  },
  {
    id: MAT_GILL,
    name: 'Violet Gills',
    colors: ['#7c678f', '#9e89b3', '#c2afd4', '#ded2eb'],
    outline: '#332642',
  },
  {
    id: MAT_MOSS,
    name: 'Moss Scarf',
    colors: ['#3d6338', '#56874a', '#78ad62', '#a2d482'],
    outline: '#1d331b',
  },
  {
    id: MAT_WOOD,
    name: 'Woodland Boots',
    colors: ['#3d2922', '#593d32', '#785546', '#99715e'],
    outline: '#1f1411',
  },
  {
    id: MAT_SPORE,
    name: 'Golden Spore',
    colors: ['#c98f22', '#f2be38', '#ffe36e', '#fff8c4'],
    outline: '#694712',
    emissive: true,
  },
  {
    id: MAT_MINT,
    name: 'Glow Dew',
    colors: ['#268c74', '#3ec49f', '#7ef2cb', '#d4ffef'],
    outline: '#14473b',
    emissive: true,
  },
  {
    id: MAT_SLEEP,
    name: 'Dream Puff',
    colors: ['#7580a8', '#9aa6d1', '#c7d1f2', '#eef2ff'],
    outline: '#363c59',
    emissive: true,
    noOutline: true,
  },
];

function buildStemBody() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Stem Body', 22, 22, 20, 11, 11, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 16) return null;
    const u = (z - 1) / 15;
    const r = Math.hypot(x, y);
    const pear = 7.9 - u * 1.9 + Math.sin(u * Math.PI) * 1.35;

    if (z >= 11 && z <= 14) {
      const ang = Math.atan2(y, x);
      const scallop = Math.sin(ang * 6) * 0.75;
      const scarfR = pear + 1.85 + scallop;
      if (r <= scarfR && r >= pear - 1.2) {
        return { mat: MAT_MOSS };
      }
    }

    if (r <= pear) {
      const n = hash3(x + 11, y + 29, z + 5);
      if (z <= 2 && n > 0.7) return { mat: MAT_GILL };
      return { mat: MAT_STEM };
    }
    return null;
  });
  return b.build();
}

function buildMushroomCap() {
  const b = new VoxelVolumeBuilder(2, 'cap', 'Mooncap Dome', 30, 30, 18, 15, 15, 2);
  const spots = [
    { x: 0, y: 0, z: 12.2, r: 3.0 },
    { x: -6.8, y: 5.8, z: 7.4, r: 2.9 },
    { x: 6.9, y: 5.5, z: 7.0, r: 2.8 },
    { x: 0.4, y: 9.8, z: 5.4, r: 2.4 },
    { x: -8.6, y: -3.2, z: 6.2, r: 2.8 },
    { x: 8.4, y: -3.6, z: 6.4, r: 2.7 },
    { x: 0.2, y: -9.2, z: 6.8, r: 3.0 },
  ];

  b.fillFn((x, y, z) => {
    if (z < 0 || z > 13) return null;
    const r = Math.hypot(x, y);
    const u = Math.max(0, Math.min(1, z / 12.5));
    const domeR = Math.max(0, 1 - u ** 1.55) ** 0.48 * 13.4;
    const lipBump = z <= 2.5 ? Math.sin((z / 2.5) * Math.PI) * 0.65 : 0;
    const outerR = domeR + lipBump;
    if (r > outerR) return null;

    if (z <= 2) {
      const underCurve = 1.6 - (r / 13.4) * 1.4;
      if ((z < underCurve && r < 11.4) || (z === 0 && r < 11.8)) {
        return { mat: MAT_GILL };
      }
    }

    for (const sp of spots) {
      if (Math.hypot(x - sp.x, y - sp.y, z - sp.z) <= sp.r) {
        return { mat: MAT_SPOT, flag: FLAG_EMISSIVE };
      }
    }
    return { mat: MAT_CAP };
  });
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 12, 6, 6, 8);
  b.fillCapsule(0, 0, 0.5, side * 1.8, 1.0, -5.2, 2.5, 2.1, MAT_WOOD);
  b.fillFn((_x, _y, z, cur) => (cur !== 0 && z >= -0.8 ? { mat: MAT_MOSS } : null));
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.3, 0.9, 2.1, 3.1, 3.8, 2.4, MAT_WOOD);
  b.fillFn((_x, y, z, cur) => {
    if (cur === 0) return null;
    if (z < 0) return { mat: 0 };
    if (y > 3.2 && z <= 1.8) return { mat: MAT_MOSS };
    return null;
  });
  return b.build();
}

const parts = {
  body: buildStemBody(),
  cap: buildMushroomCap(),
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
    baseZ: 3.8,
    sparkMat: MAT_MINT,
    altSparkMat: MAT_SPORE,
    sleepMat: MAT_SLEEP,
    sparkHeight: 27,
    phaseOffset: 1.1,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 4; i++) {
      const a = time * 0.85 + i * 1.57;
      const r = 11.5 + Math.sin(time * 1.4 + i) * 2.2;
      m.particles.push({
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        z: 22 + Math.sin(time * 2.1 + i * 1.9) * 4.5,
        size: i % 2 === 0 ? 1.5 : 1.1,
        mat: i % 2 === 0 ? MAT_MINT : MAT_SPORE,
        emissive: true,
      });
    }
  }

  const capPitch =
    action === 'sleeping' ? 0.16 : action === 'coding' ? 0.06 : -0.08 + Math.sin(time * 2.4) * 0.02;
  const capRoll =
    action === 'thinking'
      ? 0.24 + Math.sin(time * 1.8) * 0.06
      : 0.08 + Math.sin(time * 1.8) * 0.03;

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
      partKey: 'leftArm',
      x: -8.1 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.4 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 8.1 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.4 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.rightArmPitch,
      roll: m.rightArmRoll,
    },
    {
      partKey: 'cap',
      x: 0,
      y: 0,
      z: m.bodyZ + (15.1 + m.accentLift * 0.8) * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.bodyPitch + capPitch,
      roll: m.bodyRoll + capRoll,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 8.7,
      centerZ: 7.9,
      eyeSpacing: 2.9,
      eyeZOffset: 0.5,
      cheekZOffset: -0.9,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#f58c9c',
    },
    shadowRadiusX: 14.2 * m.shadowScale,
    shadowRadiusY: 6.6 * m.shadowScale,
    shadowAlpha: 0.9 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const toadling: BotSpecies = {
  id: 'toadling',
  num: '#002',
  name: 'Toadling',
  collection: 'figurines',
  role: 'Research & Memory Bot',
  accent: '#7c4ec2',
  accentSoft: 'rgba(124, 78, 194, 0.14)',
  tagline: 'Bioluminescent amethyst mooncap spirit with aqua spores',
  description:
    'A plump forest-floor companion wrapped in a scalloped moss scarf beneath an oversized glowing amethyst-and-mint cap. Tilts its hat thoughtfully while researching and puffs bioluminescent spores.',
  signatureLabel: 'Spore Puff',
  signatureDesc: 'Squishes under its glowing mooncap, then pops upward in a halo of aqua spores.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 3, label: 'Stem Z03' },
    { partKey: 'body', z: 9, label: 'Belly Z09' },
    { partKey: 'body', z: 12, label: 'Scarf Z12' },
    { partKey: 'cap', z: 2, label: 'Gills Z02' },
    { partKey: 'cap', z: 6, label: 'Spots Z06' },
    { partKey: 'cap', z: 11, label: 'Crown Z11' },
  ],
  totalSlices: 96,
  defaultYaw: 0.28,
  buildPose,
};
