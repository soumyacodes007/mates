import type {
  BotAction,
  BotSpecies,
  MaterialRamp,
  MonsterPose,
  PartTransform,
} from '../engine/types.ts';
import { computeBaseMotion } from '../engine/pose-helpers.ts';
import { FLAG_EMISSIVE, VoxelVolumeBuilder } from '../engine/voxel-builder.ts';

const MAT_OBSIDIAN = 1;
const MAT_BRASS = 2;
const MAT_CYAN = 3;
const MAT_GOLD = 4;
const MAT_SLATE = 5;
const MAT_SLEEP = 6;

const PALETTE: MaterialRamp[] = [
  {
    id: MAT_OBSIDIAN,
    name: 'Obsidian Shell',
    colors: ['#1d1e2b', '#2b2d42', '#3e425e', '#585d80'],
    outline: '#101018',
  },
  {
    id: MAT_BRASS,
    name: 'Brushed Brass',
    colors: ['#8c5b1e', '#bd812e', '#e3ad4b', '#ffe08a'],
    outline: '#36210c',
  },
  {
    id: MAT_CYAN,
    name: 'Plasma Cyan',
    colors: ['#127894', '#22b8d6', '#67e8f9', '#dcfbff'],
    outline: '#0e3c4f',
    emissive: true,
  },
  {
    id: MAT_GOLD,
    name: 'Star Core',
    colors: ['#c98a1c', '#f5b936', '#ffe36e', '#fffbd4'],
    outline: '#5e3d0c',
    emissive: true,
  },
  {
    id: MAT_SLATE,
    name: 'Matte Indigo',
    colors: ['#2b2f45', '#3e4463', '#565e85', '#747ea8'],
    outline: '#161824',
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

function buildBody() {
  const b = new VoxelVolumeBuilder(1, 'body', 'Obsidian Vessel', 24, 24, 22, 12, 12, 0);
  b.fillFn((x, y, z) => {
    if (z < 1 || z > 18) return null;
    const u = (z - 1) / 17;
    const r = Math.hypot(x, y);
    const bodyR = 7.4 + Math.sin(u * Math.PI) * 2.4;

    if (z >= 15 && z <= 17 && r <= bodyR + 1.0 && r >= bodyR - 1.8) {
      return { mat: MAT_BRASS };
    }
    if (z >= 1 && z <= 2 && r <= bodyR + 0.5 && r >= bodyR - 1.5) {
      return { mat: MAT_BRASS };
    }
    if (r <= bodyR) {
      if (z === 18 && r < 4.5) {
        return { mat: MAT_CYAN, flag: FLAG_EMISSIVE };
      }
      if (Math.abs(x) > bodyR - 1.5 && z >= 6 && z <= 12 && Math.abs(y) < 1.5) {
        return { mat: MAT_BRASS };
      }
      return { mat: MAT_OBSIDIAN };
    }
    return null;
  });
  return b.build();
}

function buildHalo() {
  const b = new VoxelVolumeBuilder(2, 'halo', 'Orbital Halo', 28, 28, 12, 14, 14, 6);
  b.fillFn((x, y, z) => {
    const r = Math.hypot(x, y);
    if (Math.abs(r - 10.6) <= 1.35 && Math.abs(z) <= 1.1) {
      return {
        mat: (Math.abs(x) + Math.abs(y)) % 4 < 1.6 ? MAT_GOLD : MAT_CYAN,
        flag: FLAG_EMISSIVE,
      };
    }
    const coreDist = Math.abs(x) + Math.abs(y) + Math.abs(z) * 1.15;
    if (coreDist <= 4.3) {
      return { mat: coreDist <= 2.3 ? MAT_GOLD : MAT_CYAN, flag: FLAG_EMISSIVE };
    }
    return null;
  });
  return b.build();
}

function buildArm(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 12, 14, 6, 6, 10);
  b.fillCapsule(0, 0, 0.8, side * 1.9, 1.0, -5.8, 2.5, 2.2, MAT_SLATE);
  b.fillFn((_x, _y, z, cur) => {
    if (cur === 0) return null;
    if (z <= -5.8) return { mat: MAT_CYAN, flag: FLAG_EMISSIVE };
    if (z >= -0.4) return { mat: MAT_BRASS };
    return null;
  });
  return b.build();
}

function buildFoot(id: number, key: string, label: string, side: -1 | 1) {
  const b = new VoxelVolumeBuilder(id, key, label, 12, 14, 8, 6, 6, 1);
  b.fillEllipsoid(side * 0.4, 1.0, 2.2, 3.1, 3.9, 2.4, MAT_SLATE);
  b.fillFn((_x, y, z, cur) => {
    if (cur === 0) return null;
    if (z < 0) return { mat: 0 };
    if (y > 3.2 && z <= 1.8) return { mat: MAT_BRASS };
    return null;
  });
  return b.build();
}

const parts = {
  body: buildBody(),
  halo: buildHalo(),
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
    baseZ: 4.0,
    sparkMat: MAT_CYAN,
    altSparkMat: MAT_GOLD,
    sleepMat: MAT_SLEEP,
    sparkHeight: 30,
  });

  if (action !== 'sleeping') {
    for (let i = 0; i < 3; i++) {
      const a = time * 1.4 + (i * Math.PI * 2) / 3;
      m.particles.push({
        x: Math.cos(a) * 11.5,
        y: Math.sin(a) * 11.5,
        z: 27 + Math.sin(time * 2.5 + i * 2) * 2.4,
        size: i === 0 ? 1.6 : 1.2,
        mat: i === 0 ? MAT_GOLD : MAT_CYAN,
        emissive: true,
      });
    }
  }

  const haloSpin =
    time * (action === 'coding' ? 3.2 : action === 'thinking' ? 2.2 : 1.1) + m.accentSpin;
  const haloTilt = action === 'sleeping' ? 0.05 : 0.28 + Math.sin(time * 1.8) * 0.06;

  const partTransforms: PartTransform[] = [
    { partKey: 'leftFoot', x: -4.2, y: m.leftFootY, z: m.leftFootZ, yaw: 0.22 },
    { partKey: 'rightFoot', x: 4.2, y: m.rightFootY, z: m.rightFootZ, yaw: -0.22 },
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
      x: -9.2 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.8 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.leftArmPitch,
      roll: m.leftArmRoll,
    },
    {
      partKey: 'rightArm',
      x: 9.2 * m.bodySx,
      y: 0.2,
      z: m.bodyZ + 11.8 * m.bodySz,
      yaw: m.bodyYaw,
      pitch: m.rightArmPitch,
      roll: m.rightArmRoll,
    },
    {
      partKey: 'halo',
      x: 0,
      y: 0,
      z: m.bodyZ + (22.6 + Math.sin(time * 2.4) * 1.1 + m.accentLift) * m.bodySz,
      yaw: m.bodyYaw + haloSpin,
      pitch: haloTilt,
      roll: Math.cos(time * 1.6) * 0.16,
    },
  ];

  return {
    parts: partTransforms,
    particles: m.particles,
    face: {
      anchorPart: 'body',
      surfaceRadius: 9.8,
      centerZ: 8.6,
      eyeSpacing: 3.1,
      eyeZOffset: 0.5,
      cheekZOffset: -0.9,
      mouthZOffset: -1.1,
      expression: m.expression,
      lookX: m.lookX,
      lookY: m.lookY,
      talkOpen: m.talkOpen,
      cheekColor: '#4cd6f0',
      eyeColor: '#dcfbff',
      mouthColor: '#9cf2ff',
    },
    shadowRadiusX: 13.5 * m.shadowScale,
    shadowRadiusY: 6.4 * m.shadowScale,
    shadowAlpha: 0.92 * m.shadowScale,
    rootBobZ: 0,
  };
}

export const orbkin: BotSpecies = {
  id: 'orbkin',
  num: '#001',
  name: 'Orbkin',
  collection: 'figurines',
  role: 'Core Reasoning Bot',
  accent: '#189ab4',
  accentSoft: 'rgba(24, 154, 180, 0.14)',
  tagline: 'Obsidian & brass celestial figurine with a hovering star-ring',
  description:
    'Forged from matte obsidian and brushed brass with glowing plasma mittens. Its floating orbital ring spins faster as reasoning deepens and pulses with golden light when an answer clicks.',
  signatureLabel: 'Orbit Pulse',
  signatureDesc: 'Spins its celestial halo at overdrive speed and fires a star-spark ring.',
  palette: PALETTE,
  parts,
  slicePreviews: [
    { partKey: 'body', z: 3, label: 'Base Z03' },
    { partKey: 'body', z: 9, label: 'Vessel Z09' },
    { partKey: 'body', z: 16, label: 'Collar Z16' },
    { partKey: 'halo', z: 4, label: 'Ring Z04' },
    { partKey: 'halo', z: 6, label: 'Core Z06' },
    { partKey: 'leftArm', z: 5, label: 'Mitten Z05' },
  ],
  totalSlices: 98,
  defaultYaw: -0.32,
  buildPose,
};
