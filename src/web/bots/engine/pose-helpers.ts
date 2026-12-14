import type { BotAction, FaceExpression, ParticleVoxel } from './types.ts';

export interface BaseMotion {
  bodyZ: number;
  bodyYaw: number;
  bodyPitch: number;
  bodyRoll: number;
  bodySx: number;
  bodySy: number;
  bodySz: number;
  leftArmPitch: number;
  rightArmPitch: number;
  leftArmRoll: number;
  rightArmRoll: number;
  leftFootY: number;
  rightFootY: number;
  leftFootZ: number;
  rightFootZ: number;
  expression: FaceExpression;
  lookX: number;
  lookY: number;
  talkOpen: number;
  shadowScale: number;
  accentLift: number;
  accentSpin: number;
  particles: ParticleVoxel[];
}

export interface MotionConfig {
  baseZ: number;
  sparkMat: number;
  altSparkMat: number;
  sleepMat: number;
  sparkHeight: number;
  phaseOffset?: number;
  floating?: boolean;
}

export function computeBaseMotion(
  action: BotAction,
  time: number,
  actionElapsed: number,
  pokeElapsed: number,
  cfg: MotionConfig,
): BaseMotion {
  const off = cfg.phaseOffset ?? 0;
  const t = time + off;
  const breathe = Math.sin(t * 2.5);
  const blinkCycle = t % 4.4;
  const isBlinking = blinkCycle > 4.22;

  let bodyZ = cfg.baseZ + (cfg.floating ? Math.sin(t * 2.2) * 1.4 : 0);
  let bodyYaw = 0;
  let bodyPitch = 0;
  let bodyRoll = 0;
  let bodySx = 1;
  let bodySy = 1;
  let bodySz = 1 + breathe * 0.024;

  let leftArmPitch = 0.1 + breathe * 0.05;
  let rightArmPitch = 0.1 - breathe * 0.05;
  let leftArmRoll = 0.14;
  let rightArmRoll = -0.14;

  let leftFootY = 1.4;
  let rightFootY = 1.4;
  let leftFootZ = 0.2;
  let rightFootZ = 0.2;

  let expression: FaceExpression = isBlinking ? 'blink' : 'happy';
  let lookX = 0;
  let lookY = 0;
  let talkOpen = 0;
  let shadowScale = cfg.floating ? 0.94 - Math.sin(t * 2.2) * 0.06 : 1;
  let accentLift = 0;
  let accentSpin = 0;
  const particles: ParticleVoxel[] = [];

  if (action === 'thinking') {
    bodyPitch = -0.05;
    bodyRoll = Math.sin(t * 1.8) * 0.09;
    leftArmPitch = -0.45;
    leftArmRoll = -0.3;
    rightArmPitch = 0.18;
    lookX = Math.sin(t * 1.6) * 1.3;
    lookY = 0.5;
    expression = isBlinking ? 'blink' : 'squint';
    accentSpin = t * 1.6;

    for (let i = 0; i < 3; i++) {
      const ang = t * 2.4 + (i * Math.PI * 2) / 3;
      particles.push({
        x: Math.cos(ang) * 10.5,
        y: Math.sin(ang) * 10.5,
        z: cfg.sparkHeight + Math.sin(t * 3.5 + i * 2) * 2.2,
        size: i === 0 ? 2.0 : 1.5,
        mat: i === 0 ? cfg.sparkMat : cfg.altSparkMat,
        emissive: true,
      });
    }
  } else if (action === 'coding') {
    const tap = Math.sin(t * 15.5);
    bodyPitch = 0.09;
    bodySz = 0.96 + Math.abs(tap) * 0.03;
    leftArmPitch = -0.68 + tap * 0.34;
    rightArmPitch = -0.68 - tap * 0.34;
    leftArmRoll = -0.24;
    rightArmRoll = 0.24;
    expression = 'squint';
    lookX = Math.sin(t * 4.8) * 0.7;
    lookY = -0.2;
    accentSpin = t * 4.2;

    for (let i = 0; i < 4; i++) {
      const phase = (t * 1.8 + i * 0.25) % 1;
      particles.push({
        x: (i - 1.5) * 3.2 + Math.sin(t * 7 + i) * 0.9,
        y: 8.5 + phase * 3.0,
        z: 9 + phase * 12,
        size: phase < 0.7 ? 1.7 : 1.1,
        mat: i % 2 === 0 ? cfg.sparkMat : cfg.altSparkMat,
        emissive: true,
      });
    }
  } else if (action === 'searching') {
    const scan = Math.sin(t * 2.4);
    bodyYaw = scan * 0.42;
    bodyZ += Math.abs(Math.sin(t * 5.2)) * 1.1;
    leftFootY = 1.4 + Math.sin(t * 5.2) * 2.1;
    rightFootY = 1.4 - Math.sin(t * 5.2) * 2.1;
    leftFootZ = 0.2 + Math.max(0, Math.sin(t * 5.2)) * 1.5;
    rightFootZ = 0.2 + Math.max(0, -Math.sin(t * 5.2)) * 1.5;
    leftArmPitch = -Math.sin(t * 5.2) * 0.36;
    rightArmPitch = Math.sin(t * 5.2) * 0.36;
    lookX = scan * 1.4;
    expression = 'wide';

    const ringPhase = (t * 1.3) % 1;
    const rad = 6.5 + ringPhase * 8.5;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + t * 1.4;
      particles.push({
        x: Math.cos(a) * rad,
        y: Math.sin(a) * rad,
        z: cfg.sparkHeight + ringPhase * 4.5,
        size: 1.4,
        mat: cfg.sparkMat,
        emissive: true,
        noOutline: true,
      });
    }
  } else if (action === 'talking') {
    talkOpen = Math.sin(t * 12) * 0.5 + 0.5;
    bodyZ += Math.sin(t * 6) * 0.45;
    bodyRoll = Math.sin(t * 4.2) * 0.05;
    leftArmPitch = -0.32 + Math.sin(t * 6.8) * 0.3;
    rightArmPitch = -0.5 + Math.cos(t * 6.8) * 0.34;
    rightArmRoll = -0.32;
    expression = isBlinking ? 'blink' : 'talk';
    accentLift = talkOpen * 0.7;
  } else if (action === 'celebrate') {
    const hop = Math.abs(Math.sin(t * 6.4));
    bodyZ += hop * 5.6;
    bodySz = 1 + (hop - 0.4) * 0.14;
    bodySx = 1 - (hop - 0.4) * 0.08;
    bodySy = bodySx;
    leftArmPitch = -1.6 + Math.sin(t * 13) * 0.26;
    rightArmPitch = -1.6 - Math.sin(t * 13) * 0.26;
    leftArmRoll = 0.4;
    rightArmRoll = -0.4;
    leftFootZ = 0.2 + hop * 4.0;
    rightFootZ = 0.2 + hop * 4.0;
    shadowScale *= 1 - hop * 0.22;
    accentLift = hop * 1.8;
    accentSpin = t * 3.5;
    expression = 'joy';

    for (let i = 0; i < 6; i++) {
      const phase = (t * 1.3 + i / 6) % 1;
      const a = i * 1.05 + t * 1.9;
      const dist = 6 + phase * 9;
      particles.push({
        x: Math.cos(a) * dist,
        y: Math.sin(a) * dist,
        z: cfg.sparkHeight - 2 + Math.sin(phase * Math.PI) * 12,
        size: 1.7,
        mat: i % 2 === 0 ? cfg.sparkMat : cfg.altSparkMat,
        emissive: true,
      });
    }
  } else if (action === 'error') {
    bodyRoll = Math.sin(t * 27) * 0.13;
    bodyYaw = Math.sin(t * 18) * 0.15;
    leftArmPitch = -0.85;
    rightArmPitch = -0.85;
    leftArmRoll = 0.5;
    rightArmRoll = -0.5;
    expression = 'dizzy';
  } else if (action === 'sleeping') {
    const slow = Math.sin(t * 1.3);
    bodyZ = Math.max(2.2, cfg.baseZ - 0.8) + slow * 0.3;
    bodySz = 0.9 + slow * 0.04;
    bodySx = 1.07 - slow * 0.02;
    bodySy = bodySx;
    bodyPitch = 0.08;
    leftArmPitch = 0.34;
    rightArmPitch = 0.34;
    expression = 'sleep';

    for (let i = 0; i < 2; i++) {
      const phase = (t * 0.52 + i * 0.5) % 1;
      particles.push({
        x: 7.5 + phase * 4.5,
        y: 2,
        z: cfg.sparkHeight - 3 + phase * 11,
        size: 1.4 + phase * 1.1,
        mat: cfg.sleepMat,
        emissive: true,
        noOutline: true,
      });
    }
  } else if (action === 'signature') {
    const u = actionElapsed % 1.85;
    if (u < 0.44) {
      const c = u / 0.44;
      bodySz = 1 - c * 0.22;
      bodySx = 1 + c * 0.15;
      bodySy = bodySx;
      bodyZ -= c * 0.9;
      leftArmPitch = 0.35 * c;
      rightArmPitch = 0.35 * c;
      expression = 'squint';
    } else if (u < 1.05) {
      const p = (u - 0.44) / 0.61;
      const arc = Math.sin(p * Math.PI);
      bodyZ += arc * 6.5;
      bodySz = 1 + arc * 0.16;
      bodySx = 1 - arc * 0.08;
      bodySy = bodySx;
      leftArmPitch = -1.75 * arc;
      rightArmPitch = -1.75 * arc;
      leftArmRoll = 0.48 * arc;
      rightArmRoll = -0.48 * arc;
      leftFootZ = 0.2 + arc * 4.5;
      rightFootZ = 0.2 + arc * 4.5;
      accentLift = arc * 3.4;
      accentSpin = p * Math.PI * 2;
      shadowScale *= 1 - arc * 0.26;
      expression = 'joy';

      for (let i = 0; i < 9; i++) {
        const a = (i * Math.PI * 2) / 9 + p * 1.0;
        const dist = 5 + p * 13;
        particles.push({
          x: Math.cos(a) * dist,
          y: Math.sin(a) * dist,
          z: cfg.sparkHeight - 2 + arc * 10 + (i % 2) * 2.5,
          size: 2.0 - p * 0.75,
          mat: i % 2 === 0 ? cfg.sparkMat : cfg.altSparkMat,
          emissive: true,
        });
      }
    } else {
      const s = (u - 1.05) / 0.8;
      const bounce = Math.sin(s * Math.PI * 2) * Math.exp(-s * 3.5);
      bodySz = 1 - bounce * 0.12;
      bodySx = 1 + bounce * 0.08;
      bodySy = bodySx;
      accentLift = bounce * 1.4;
      expression = 'happy';
    }
  }

  if (pokeElapsed >= 0 && pokeElapsed < 0.72) {
    const p = pokeElapsed / 0.72;
    const wobble = Math.sin(p * Math.PI * 3) * (1 - p);
    bodySz *= 1 - wobble * 0.23;
    bodySx *= 1 + wobble * 0.17;
    bodySy *= 1 + wobble * 0.17;
    bodyZ += Math.max(0, Math.sin(p * Math.PI)) * 2.8;
    leftArmPitch = -1.3 * (1 - p) + leftArmPitch * p;
    rightArmPitch = -1.3 * (1 - p) + rightArmPitch * p;
    accentLift += wobble * 2.4;
    expression = p < 0.45 ? 'poke' : 'joy';

    for (let i = 0; i < 5; i++) {
      const a = i * 1.25 + p * 2.0;
      const dist = 5 + p * 10;
      particles.push({
        x: Math.cos(a) * dist,
        y: Math.sin(a) * dist,
        z: cfg.sparkHeight - 2 + Math.sin(p * Math.PI) * 8,
        size: 1.7 * (1 - p * 0.35),
        mat: i % 2 === 0 ? cfg.sparkMat : cfg.altSparkMat,
        emissive: true,
      });
    }
  }

  return {
    bodyZ,
    bodyYaw,
    bodyPitch,
    bodyRoll,
    bodySx,
    bodySy,
    bodySz,
    leftArmPitch,
    rightArmPitch,
    leftArmRoll,
    rightArmRoll,
    leftFootY,
    rightFootY,
    leftFootZ,
    rightFootZ,
    expression,
    lookX,
    lookY,
    talkOpen,
    shadowScale,
    accentLift,
    accentSpin,
    particles,
  };
}
