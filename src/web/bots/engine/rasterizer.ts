import type {
  BotSpecies,
  FaceSpec,
  MaterialRamp,
  MonsterPose,
  PartTransform,
  VoxelPart,
} from './types.ts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function packAbgr(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

interface CompiledPaletteEntry {
  shades: [number, number, number, number];
  outline: number;
  emissive: boolean;
  noOutline: boolean;
}

export interface RenderOptions {
  width: number;
  height: number;
  yaw: number;
  scale?: number;
  sliceSeparation?: number;
  darkMode?: boolean;
  showShadow?: boolean;
  groundYRatio?: number;
}

export class VoxelRasterizer {
  private width = 0;
  private height = 0;
  private depthBuf = new Float32Array(0);
  private partBuf = new Uint16Array(0);
  private matBuf = new Uint8Array(0);
  private flagBuf = new Uint8Array(0);
  private pixelBuf = new Uint32Array(0);
  private imageData: ImageData | null = null;
  private lightPaletteCache = new WeakMap<MaterialRamp[], CompiledPaletteEntry[]>();
  private darkPaletteCache = new WeakMap<MaterialRamp[], CompiledPaletteEntry[]>();

  private ensureBuffers(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (this.width === w && this.height === h && this.imageData) return;
    this.width = w;
    this.height = h;
    const len = w * h;
    this.depthBuf = new Float32Array(len);
    this.partBuf = new Uint16Array(len);
    this.matBuf = new Uint8Array(len);
    this.flagBuf = new Uint8Array(len);
    this.imageData = ctx.createImageData(w, h);
    this.pixelBuf = new Uint32Array(this.imageData.data.buffer);
  }

  private getCompiledPalette(palette: MaterialRamp[], darkMode: boolean): CompiledPaletteEntry[] {
    const cache = darkMode ? this.darkPaletteCache : this.lightPaletteCache;
    const cached = cache.get(palette);
    if (cached) return cached;

    const maxId = palette.reduce((m, item) => Math.max(m, item.id), 0);
    const table: CompiledPaletteEntry[] = new Array(maxId + 1);
    const defaultOutline = darkMode ? packAbgr(42, 46, 62, 255) : packAbgr(40, 30, 27, 255);

    for (const item of palette) {
      const shades: [number, number, number, number] = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        const [r, g, b] = hexToRgb(item.colors[i]);
        shades[i] = packAbgr(r, g, b, 255);
      }
      let outline = defaultOutline;
      if (item.outline) {
        const [or, og, ob] = hexToRgb(item.outline);
        if (darkMode) {
          const lum = or * 0.299 + og * 0.587 + ob * 0.114;
          outline =
            lum < 36
              ? packAbgr(
                  Math.min(255, or + 22),
                  Math.min(255, og + 24),
                  Math.min(255, ob + 34),
                  255,
                )
              : packAbgr(or, og, ob, 255);
        } else {
          outline = packAbgr(or, og, ob, 255);
        }
      }
      table[item.id] = {
        shades,
        outline,
        emissive: Boolean(item.emissive),
        noOutline: Boolean(item.noOutline),
      };
    }

    cache.set(palette, table);
    return table;
  }

  render(
    ctx: CanvasRenderingContext2D,
    species: BotSpecies,
    pose: MonsterPose,
    options: RenderOptions,
  ): void {
    const w = options.width;
    const h = options.height;
    this.ensureBuffers(ctx, w, h);

    this.depthBuf.fill(-1e9);
    this.partBuf.fill(0);
    this.matBuf.fill(0);
    this.flagBuf.fill(0);
    this.pixelBuf.fill(0);

    const darkMode = Boolean(options.darkMode);
    const showShadow = options.showShadow ?? true;
    const palette = this.getCompiledPalette(species.palette, darkMode);
    const scale = options.scale ?? 1.9;
    const sliceSep = options.sliceSeparation ?? 0;
    const cx = w * 0.5;
    const groundY = h * (options.groundYRatio ?? (showShadow ? 0.78 : 0.85));

    const cosCam = Math.cos(options.yaw);
    const sinCam = Math.sin(options.yaw);
    const pitchRad = (25 * Math.PI) / 180;
    const sinP = Math.sin(pitchRad);
    const cosP = Math.cos(pitchRad);

    const lightX = -0.44;
    const lightY = 0.56;
    const lightZ = 0.7;

    if (showShadow) {
      this.drawGroundShadow(
        cx,
        groundY + 1.8 * scale,
        pose.shadowRadiusX * scale,
        pose.shadowRadiusY * scale,
        pose.shadowAlpha,
        darkMode,
        species.accent,
      );
    }

    const transformMap = new Map<string, PartTransform>();

    for (let pIdx = 0; pIdx < pose.parts.length; pIdx++) {
      const tr = pose.parts[pIdx];
      transformMap.set(tr.partKey, tr);
      if (tr.hidden) continue;
      const part = species.parts[tr.partKey];
      if (!part) continue;

      this.rasterizePartInverse(
        part,
        tr,
        pIdx,
        pose.rootBobZ,
        palette,
        w,
        h,
        cx,
        groundY,
        scale,
        sliceSep,
        cosCam,
        sinCam,
        cosP,
        sinP,
        lightX,
        lightY,
        lightZ,
      );
    }

    for (const pt of pose.particles) {
      const entry = palette[pt.mat];
      if (!entry) continue;

      const wx = pt.x;
      const wy = pt.y;
      const wz = pt.z + pose.rootBobZ;

      const rx = wx * cosCam - wy * sinCam;
      const ry = wx * sinCam + wy * cosCam;
      const rz = wz;

      const sx = Math.round(cx + rx * scale);
      const sy = Math.round(groundY - (rz * cosP - ry * sinP) * scale);
      const depth = ry * cosP + rz * sinP + 0.5;
      const pSize = Math.max(1, Math.round(pt.size * (scale / 1.5)));

      const color = entry.shades[pt.emissive ? 3 : 2];
      const fl =
        (pt.emissive || entry.emissive ? 1 : 0) | (pt.noOutline || entry.noOutline ? 2 : 0);
      const pId = pt.partId ?? 900;

      const half = Math.floor(pSize * 0.5);
      for (let dy = -half; dy < pSize - half; dy++) {
        const py = sy + dy;
        if (py < 1 || py >= h - 1) continue;
        const row = py * w;
        for (let dx = -half; dx < pSize - half; dx++) {
          const px = sx + dx;
          if (px < 1 || px >= w - 1) continue;
          const idx = row + px;
          if (depth > this.depthBuf[idx]) {
            this.depthBuf[idx] = depth;
            this.partBuf[idx] = pId;
            this.matBuf[idx] = pt.mat;
            this.flagBuf[idx] = fl;
            this.pixelBuf[idx] = color;
          }
        }
      }
    }

    if (sliceSep < 0.08) {
      this.drawFace(
        pose.face,
        transformMap.get(pose.face.anchorPart),
        pose.rootBobZ,
        cx,
        groundY,
        scale,
        cosCam,
        sinCam,
        cosP,
        sinP,
        darkMode,
      );
    }

    this.applyOutlines(w, h, palette, darkMode);

    if (this.imageData) {
      ctx.putImageData(this.imageData, 0, 0);
    }
  }

  private rasterizePartInverse(
    part: VoxelPart,
    tr: PartTransform,
    pIdx: number,
    rootBobZ: number,
    palette: CompiledPaletteEntry[],
    w: number,
    h: number,
    cx: number,
    groundY: number,
    scale: number,
    sliceSep: number,
    cosCam: number,
    sinCam: number,
    cosP: number,
    sinP: number,
    lightX: number,
    lightY: number,
    lightZ: number,
  ): void {
    const yaw = tr.yaw ?? 0;
    const pitch = tr.pitch ?? 0;
    const roll = tr.roll ?? 0;
    const psx = tr.sx ?? 1;
    const psy = tr.sy ?? 1;
    const psz = (tr.sz ?? 1) + sliceSep * 0.65;

    const cY = Math.cos(yaw);
    const sY = Math.sin(yaw);
    const cP = Math.cos(pitch);
    const sP = Math.sin(pitch);
    const cR = Math.cos(roll);
    const sR = Math.sin(roll);

    const r00 = cY * cR - sY * sP * sR;
    const r01 = -sY * cP;
    const r02 = cY * sR + sY * sP * cR;
    const r10 = sY * cR + cY * sP * sR;
    const r11 = cY * cP;
    const r12 = sY * sR - cY * sP * cR;
    const r20 = -cP * sR;
    const r21 = sP;
    const r22 = cP * cR;

    const m00 = r00 * psx;
    const m01 = r01 * psy;
    const m02 = r02 * psz;
    const m10 = r10 * psx;
    const m11 = r11 * psy;
    const m12 = r12 * psz;
    const m20 = r20 * psx;
    const m21 = r21 * psy;
    const m22 = r22 * psz;

    const a00 = (m00 * cosCam - m10 * sinCam) * scale;
    const a01 = (m01 * cosCam - m11 * sinCam) * scale;
    const a02 = (m02 * cosCam - m12 * sinCam) * scale;

    const ry0 = m00 * sinCam + m10 * cosCam;
    const ry1 = m01 * sinCam + m11 * cosCam;
    const ry2 = m02 * sinCam + m12 * cosCam;

    const a10 = -(m20 * cosP - ry0 * sinP) * scale;
    const a11 = -(m21 * cosP - ry1 * sinP) * scale;
    const a12 = -(m22 * cosP - ry2 * sinP) * scale;

    const d0 = ry0 * cosP + m20 * sinP;
    const d1 = ry1 * cosP + m21 * sinP;
    const d2 = ry2 * cosP + m22 * sinP;

    const baseX = tr.x;
    const baseY = tr.y;
    const baseZ = tr.z + rootBobZ + sliceSep * pIdx * 2.2;
    const baseRx = baseX * cosCam - baseY * sinCam;
    const baseRy = baseX * sinCam + baseY * cosCam;
    const tx = cx + baseRx * scale;
    const ty = groundY - (baseZ * cosP - baseRy * sinP) * scale;
    const td = baseRy * cosP + baseZ * sinP;

    const n00 = r00 * cosCam - r10 * sinCam;
    const n01 = r01 * cosCam - r11 * sinCam;
    const n02 = r02 * cosCam - r12 * sinCam;
    const n10 = r00 * sinCam + r10 * cosCam;
    const n11 = r01 * sinCam + r11 * cosCam;
    const n12 = r02 * sinCam + r12 * cosCam;
    const n20 = r20;
    const n21 = r21;
    const n22 = r22;

    const ln0 = n00 * lightX + n10 * lightY + n20 * lightZ;
    const ln1 = n01 * lightX + n11 * lightY + n21 * lightZ;
    const ln2 = n02 * lightX + n12 * lightY + n22 * lightZ;

    const minX = part.minX - 0.6;
    const maxX = part.maxX + 0.6;
    const minY = part.minY - 0.6;
    const maxY = part.maxY + 0.6;
    const minZ = part.minZ;
    const maxZ = part.maxZ;

    const xs = [minX, maxX];
    const ys = [minY, maxY];
    const zs = [minZ - 0.6, maxZ + 0.6];

    let sMinX = 1e9;
    let sMaxX = -1e9;
    let sMinY = 1e9;
    let sMaxY = -1e9;
    for (const bx of xs) {
      for (const by of ys) {
        for (const bz of zs) {
          const sx = tx + a00 * bx + a01 * by + a02 * bz;
          const sy = ty + a10 * bx + a11 * by + a12 * bz;
          if (sx < sMinX) sMinX = sx;
          if (sx > sMaxX) sMaxX = sx;
          if (sy < sMinY) sMinY = sy;
          if (sy > sMaxY) sMaxY = sy;
        }
      }
    }

    const pxStart = Math.max(1, Math.floor(sMinX));
    const pxEnd = Math.min(w - 2, Math.ceil(sMaxX));
    const pyStart = Math.max(1, Math.floor(sMinY));
    const pyEnd = Math.min(h - 2, Math.ceil(sMaxY));
    if (pxStart > pxEnd || pyStart > pyEnd) return;

    const voxels = part.voxels;
    const flags = part.flags;
    const nxBuf = part.nxBuf;
    const nyBuf = part.nyBuf;
    const nzBuf = part.nzBuf;
    const sxDim = part.sx;
    const syDim = part.sy;
    const szDim = part.sz;
    const ox = part.ox;
    const oy = part.oy;
    const oz = part.oz;
    const partId = part.id;

    if (sliceSep > 0.04) {
      const detXY = a00 * a11 - a01 * a10;
      if (Math.abs(detXY) < 0.05) return;
      const inv00 = a11 / detXY;
      const inv01 = -a01 / detXY;
      const inv10 = -a10 / detXY;
      const inv11 = a00 / detXY;

      for (let iz = Math.floor(minZ + oz); iz <= Math.ceil(maxZ + oz); iz++) {
        if (iz < 0 || iz >= szDim) continue;
        const lz = iz - oz;
        const sliceOff = iz * syDim * sxDim;
        const stx = tx + a02 * lz;
        const sty = ty + a12 * lz;
        const std = td + d2 * lz;

        for (let py = pyStart; py <= pyEnd; py++) {
          const uy = py - sty;
          const row = py * w;
          for (let px = pxStart; px <= pxEnd; px++) {
            const ux = px - stx;
            const lx = inv00 * ux + inv01 * uy;
            const ly = inv10 * ux + inv11 * uy;
            const ix = Math.round(lx + ox);
            const iy = Math.round(ly + oy);
            if (ix < 0 || ix >= sxDim || iy < 0 || iy >= syDim) continue;
            const vIdx = sliceOff + iy * sxDim + ix;
            const mat = voxels[vIdx];
            if (mat === 0) continue;
            const depth = std + d0 * lx + d1 * ly;
            const pIdxBuf = row + px;
            if (depth <= this.depthBuf[pIdxBuf]) continue;
            const entry = palette[mat];
            if (!entry) continue;
            const fl = flags[vIdx];
            const isEmissive = (fl & 1) !== 0 || entry.emissive;
            const color = isEmissive
              ? entry.shades[nzBuf[vIdx] > 0.35 ? 3 : 2]
              : entry.shades[
                  nxBuf[vIdx] * ln0 + nyBuf[vIdx] * ln1 + nzBuf[vIdx] * ln2 > 0.55
                    ? 3
                    : nxBuf[vIdx] * ln0 + nyBuf[vIdx] * ln1 + nzBuf[vIdx] * ln2 > 0.12
                      ? 2
                      : nxBuf[vIdx] * ln0 + nyBuf[vIdx] * ln1 + nzBuf[vIdx] * ln2 > -0.28
                        ? 1
                        : 0
                ];
            this.depthBuf[pIdxBuf] = depth;
            this.partBuf[pIdxBuf] = partId;
            this.matBuf[pIdxBuf] = mat;
            this.flagBuf[pIdxBuf] =
              (isEmissive ? 1 : 0) | ((fl & 2) !== 0 || entry.noOutline ? 2 : 0);
            this.pixelBuf[pIdxBuf] = color;
          }
        }
      }
      return;
    }

    const det3 =
      a00 * (a11 * d2 - a12 * d1) - a01 * (a10 * d2 - a12 * d0) + a02 * (a10 * d1 - a11 * d0);
    if (Math.abs(det3) < 0.0001) return;

    const invDet = 1 / det3;
    const c00 = (a11 * d2 - a12 * d1) * invDet;
    const c01 = -(a01 * d2 - a02 * d1) * invDet;
    const c02 = (a01 * a12 - a02 * a11) * invDet;

    const c10 = -(a10 * d2 - a12 * d0) * invDet;
    const c11 = (a00 * d2 - a02 * d0) * invDet;
    const c12 = -(a00 * a12 - a02 * a10) * invDet;

    const c20 = (a10 * d1 - a11 * d0) * invDet;
    const c21 = -(a00 * d1 - a01 * d0) * invDet;
    const c22 = (a00 * a11 - a01 * a10) * invDet;

    const rayDx = -c02;
    const rayDy = -c12;
    const rayDz = -c22;
    const rayLen = Math.hypot(rayDx, rayDy, rayDz) || 1;
    const stepSize = 0.55 / rayLen;

    let minDepth = 1e9;
    let maxDepth = -1e9;
    for (const bx of xs) {
      for (const by of ys) {
        for (const bz of zs) {
          const dp = td + d0 * bx + d1 * by + d2 * bz;
          if (dp < minDepth) minDepth = dp;
          if (dp > maxDepth) maxDepth = dp;
        }
      }
    }

    const slabXMin = minX + ox - 0.5;
    const slabXMax = maxX + ox + 0.5;
    const slabYMin = minY + oy - 0.5;
    const slabYMax = maxY + oy + 0.5;
    const slabZMin = minZ + oz - 0.5;
    const slabZMax = maxZ + oz + 0.5;

    const invRx = Math.abs(rayDx) > 1e-6 ? 1 / rayDx : 1e9;
    const invRy = Math.abs(rayDy) > 1e-6 ? 1 / rayDy : 1e9;
    const invRz = Math.abs(rayDz) > 1e-6 ? 1 / rayDz : 1e9;
    const zStride = syDim * sxDim;

    for (let py = pyStart; py <= pyEnd; py++) {
      const uy = py - ty;
      const row = py * w;
      for (let px = pxStart; px <= pxEnd; px++) {
        const pIdxBuf = row + px;
        if (maxDepth <= this.depthBuf[pIdxBuf]) continue;

        const ux = px - tx;
        const startDepth = maxDepth;
        const ud0 = startDepth - td;

        const ox0 = c00 * ux + c01 * uy + c02 * ud0 + ox;
        const oy0 = c10 * ux + c11 * uy + c12 * ud0 + oy;
        const oz0 = c20 * ux + c21 * uy + c22 * ud0 + oz;

        let tEnter = 0;
        let tExit = startDepth - Math.max(minDepth, this.depthBuf[pIdxBuf]);

        if (Math.abs(rayDx) > 1e-6) {
          const t1 = (slabXMin - ox0) * invRx;
          const t2 = (slabXMax - ox0) * invRx;
          const lo = t1 < t2 ? t1 : t2;
          const hi = t1 < t2 ? t2 : t1;
          if (lo > tEnter) tEnter = lo;
          if (hi < tExit) tExit = hi;
        } else if (ox0 < slabXMin || ox0 > slabXMax) {
          continue;
        }

        if (Math.abs(rayDy) > 1e-6) {
          const t1 = (slabYMin - oy0) * invRy;
          const t2 = (slabYMax - oy0) * invRy;
          const lo = t1 < t2 ? t1 : t2;
          const hi = t1 < t2 ? t2 : t1;
          if (lo > tEnter) tEnter = lo;
          if (hi < tExit) tExit = hi;
        } else if (oy0 < slabYMin || oy0 > slabYMax) {
          continue;
        }

        if (Math.abs(rayDz) > 1e-6) {
          const t1 = (slabZMin - oz0) * invRz;
          const t2 = (slabZMax - oz0) * invRz;
          const lo = t1 < t2 ? t1 : t2;
          const hi = t1 < t2 ? t2 : t1;
          if (lo > tEnter) tEnter = lo;
          if (hi < tExit) tExit = hi;
        } else if (oz0 < slabZMin || oz0 > slabZMax) {
          continue;
        }

        if (tEnter > tExit) continue;

        for (let t = tEnter; t <= tExit; t += stepSize) {
          const gx = ox0 + rayDx * t;
          const gy = oy0 + rayDy * t;
          const gz = oz0 + rayDz * t;

          const ix = Math.round(gx);
          const iy = Math.round(gy);
          const iz = Math.round(gz);
          if (ix < 0 || ix >= sxDim || iy < 0 || iy >= syDim || iz < 0 || iz >= szDim) continue;

          const vIdx = iz * zStride + iy * sxDim + ix;
          const mat = voxels[vIdx];
          if (mat === 0) continue;

          const hitDepth = startDepth - t;
          if (hitDepth <= this.depthBuf[pIdxBuf]) break;

          const entry = palette[mat];
          if (!entry) break;

          const fl = flags[vIdx];
          const isEmissive = (fl & 1) !== 0 || entry.emissive;

          let color: number;
          if (isEmissive) {
            color = entry.shades[nzBuf[vIdx] > 0.35 ? 3 : nzBuf[vIdx] > -0.1 ? 2 : 1];
          } else {
            const lit = nxBuf[vIdx] * ln0 + nyBuf[vIdx] * ln1 + nzBuf[vIdx] * ln2;
            const shadeIdx = lit > 0.56 ? 3 : lit > 0.14 ? 2 : lit > -0.26 ? 1 : 0;
            color = entry.shades[shadeIdx];
          }

          this.depthBuf[pIdxBuf] = hitDepth;
          this.partBuf[pIdxBuf] = partId;
          this.matBuf[pIdxBuf] = mat;
          this.flagBuf[pIdxBuf] =
            (isEmissive ? 1 : 0) | ((fl & 2) !== 0 || entry.noOutline ? 2 : 0);
          this.pixelBuf[pIdxBuf] = color;
          break;
        }
      }
    }
  }

  private drawGroundShadow(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    alpha: number,
    darkMode: boolean,
    accentHex: string,
  ): void {
    const w = this.width;
    const h = this.height;
    const minX = Math.max(0, Math.floor(cx - rx - 1));
    const maxX = Math.min(w - 1, Math.ceil(cx + rx + 1));
    const minY = Math.max(0, Math.floor(cy - ry - 1));
    const maxY = Math.min(h - 1, Math.ceil(cy + ry + 1));

    const [ar, ag, ab] = hexToRgb(accentHex);
    const outerCol = darkMode
      ? packAbgr(
          Math.round(ar * 0.35),
          Math.round(ag * 0.35),
          Math.round(ab * 0.42),
          Math.round(alpha * 65),
        )
      : packAbgr(214, 206, 195, Math.round(alpha * 135));
    const innerCol = darkMode
      ? packAbgr(
          Math.round(ar * 0.46),
          Math.round(ag * 0.46),
          Math.round(ab * 0.54),
          Math.round(alpha * 100),
        )
      : packAbgr(194, 186, 174, Math.round(alpha * 175));

    const invRx = 1 / Math.max(1, rx);
    const invRy = 1 / Math.max(1, ry);

    for (let py = minY; py <= maxY; py++) {
      const dy = (py - cy) * invRy;
      const dy2 = dy * dy;
      const row = py * w;
      for (let px = minX; px <= maxX; px++) {
        const dx = (px - cx) * invRx;
        const d2 = dx * dx + dy2;
        if (d2 <= 0.56) {
          this.pixelBuf[row + px] = innerCol;
        } else if (d2 <= 1.0) {
          this.pixelBuf[row + px] = outerCol;
        }
      }
    }
  }

  private drawFace(
    face: FaceSpec,
    anchor: PartTransform | undefined,
    rootBobZ: number,
    cx: number,
    groundY: number,
    scale: number,
    cosCam: number,
    sinCam: number,
    cosP: number,
    sinP: number,
    darkMode: boolean,
  ): void {
    if (!anchor || anchor.hidden) return;
    const yaw = anchor.yaw ?? 0;
    const pitch = anchor.pitch ?? 0;
    const roll = anchor.roll ?? 0;
    const psx = anchor.sx ?? 1;
    const psy = anchor.sy ?? 1;
    const psz = anchor.sz ?? 1;

    const cY = Math.cos(yaw);
    const sY = Math.sin(yaw);
    const cP = Math.cos(pitch);
    const sP = Math.sin(pitch);
    const cR = Math.cos(roll);
    const sR = Math.sin(roll);

    const m00 = cY * cR - sY * sP * sR;
    const m01 = -sY * cP;
    const m02 = cY * sR + sY * sP * cR;
    const m10 = sY * cR + cY * sP * sR;
    const m11 = cY * cP;
    const m12 = sY * sR - cY * sP * cR;
    const m20 = -cP * sR;
    const m21 = sP;
    const m22 = cP * cR;

    const fwdWorldX = m01;
    const fwdWorldY = m11;
    const fwdCamY = fwdWorldX * sinCam + fwdWorldY * cosCam;
    if (fwdCamY < 0.16) return;

    const projectLocal = (lx: number, ly: number, lz: number) => {
      const sx0 = lx * psx;
      const sy0 = ly * psy;
      const sz0 = lz * psz;
      const wx = anchor.x + m00 * sx0 + m01 * sy0 + m02 * sz0;
      const wy = anchor.y + m10 * sx0 + m11 * sy0 + m12 * sz0;
      const wz = anchor.z + rootBobZ + m20 * sx0 + m21 * sy0 + m22 * sz0;
      const rx = wx * cosCam - wy * sinCam;
      const ry = wx * sinCam + wy * cosCam;
      const rz = wz;
      return {
        x: Math.round(cx + rx * scale),
        y: Math.round(groundY - (rz * cosP - ry * sinP) * scale),
        depth: ry * cosP + rz * sinP + 2.4,
      };
    };

    const w = this.width;
    const h = this.height;
    const [eir, eig, eib] = face.eyeColor
      ? hexToRgb(face.eyeColor)
      : darkMode
        ? [18, 14, 22]
        : [32, 22, 22];
    const ink = packAbgr(eir, eig, eib, 255);
    const [mir, mig, mib] = face.mouthColor ? hexToRgb(face.mouthColor) : [eir, eig, eib];
    const mouthInk = packAbgr(mir, mig, mib, 255);
    const shine = packAbgr(255, 255, 255, 255);
    const [cr, cg, cb] = hexToRgb(face.cheekColor);
    const cheekCol = packAbgr(cr, cg, cb, 255);
    const mouthInner = packAbgr(182, 74, 82, 255);
    const eyeSize = scale >= 2.2 ? 3 : scale >= 1.45 ? 2 : 1;

    const putFacePx = (px: number, py: number, depth: number, col: number) => {
      if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1) return;
      const idx = py * w + px;
      if (this.partBuf[idx] === 0) return;
      if (depth >= this.depthBuf[idx]) {
        this.pixelBuf[idx] = col;
        this.flagBuf[idx] |= 1;
      }
    };

    const r = face.surfaceRadius;
    const lookX = face.lookX * 1.0;
    const lookZ = face.lookY * 0.8;

    const drawEye = (side: -1 | 1) => {
      const ex = side * face.eyeSpacing + lookX;
      const ey = Math.sqrt(Math.max(4, r * r - ex * ex * 0.55));
      const ez = face.centerZ + face.eyeZOffset + lookZ;
      const p = projectLocal(ex, ey, ez);

      if (face.expression === 'blink' || face.expression === 'sleep') {
        const half = eyeSize >= 3 ? 2 : 1;
        for (let dx = -half; dx <= half; dx++) {
          putFacePx(
            p.x + dx,
            p.y + (face.expression === 'sleep' && Math.abs(dx) < half ? 1 : 0),
            p.depth,
            ink,
          );
        }
        return;
      }

      if (face.expression === 'joy') {
        putFacePx(p.x - 1, p.y + 1, p.depth, ink);
        putFacePx(p.x, p.y, p.depth, ink);
        putFacePx(p.x + 1, p.y + 1, p.depth, ink);
        if (eyeSize >= 3) {
          putFacePx(p.x - 2, p.y + 2, p.depth, ink);
          putFacePx(p.x + 2, p.y + 2, p.depth, ink);
        }
        return;
      }

      if (face.expression === 'dizzy') {
        putFacePx(p.x - 1, p.y - 1, p.depth, ink);
        putFacePx(p.x + 1, p.y - 1, p.depth, ink);
        putFacePx(p.x, p.y, p.depth, ink);
        putFacePx(p.x - 1, p.y + 1, p.depth, ink);
        putFacePx(p.x + 1, p.y + 1, p.depth, ink);
        return;
      }

      if (face.expression === 'squint') {
        const half = eyeSize >= 3 ? 2 : 1;
        for (let dx = -half; dx <= half; dx++) {
          putFacePx(p.x + dx, p.y, p.depth, ink);
          putFacePx(p.x + dx, p.y + 1, p.depth, ink);
        }
        putFacePx(p.x - half + 1, p.y, p.depth, shine);
        return;
      }

      if (eyeSize === 1) {
        putFacePx(p.x, p.y, p.depth, ink);
        putFacePx(p.x + 1, p.y, p.depth, ink);
        putFacePx(p.x, p.y + 1, p.depth, ink);
        putFacePx(p.x + 1, p.y + 1, p.depth, ink);
        putFacePx(p.x, p.y, p.depth, shine);
        return;
      }

      if (eyeSize === 2) {
        const tall = face.expression === 'wide' || face.expression === 'poke';
        for (let dy = -1; dy <= (tall ? 2 : 1); dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            putFacePx(p.x + dx, p.y + dy, p.depth, ink);
          }
        }
        putFacePx(p.x - 1, p.y - 1, p.depth, shine);
        if (tall) putFacePx(p.x + 1, p.y + 1, p.depth, shine);
        return;
      }

      const tall = face.expression === 'wide' || face.expression === 'poke';
      for (let dy = -2; dy <= (tall ? 3 : 2); dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (Math.abs(dx) === 2 && (dy === -2 || dy === (tall ? 3 : 2))) continue;
          putFacePx(p.x + dx, p.y + dy, p.depth, ink);
        }
      }
      putFacePx(p.x - 1, p.y - 1, p.depth, shine);
      putFacePx(p.x, p.y - 1, p.depth, shine);
      putFacePx(p.x - 1, p.y, p.depth, shine);
      if (tall) putFacePx(p.x + 1, p.y + 1, p.depth, shine);
    };

    drawEye(-1);
    drawEye(1);

    for (const side of [-1, 1] as const) {
      const chx = side * (face.eyeSpacing + 2.5) + lookX * 0.4;
      const chy = Math.sqrt(Math.max(4, r * r - chx * chx * 0.6));
      const chz = face.centerZ + face.cheekZOffset;
      const cp = projectLocal(chx, chy, chz);
      const cw = eyeSize >= 3 ? 3 : 2;
      const ch = eyeSize >= 3 ? 2 : 1;
      for (let dy = 0; dy < ch; dy++) {
        for (let dx = 0; dx < cw; dx++) {
          putFacePx(cp.x + dx * side, cp.y + dy, cp.depth, cheekCol);
        }
      }
    }

    const mp = projectLocal(lookX * 0.5, r + 0.25, face.centerZ + face.mouthZOffset);
    if (face.expression === 'dizzy') {
      putFacePx(mp.x - 2, mp.y + 1, mp.depth, mouthInk);
      putFacePx(mp.x - 1, mp.y, mp.depth, mouthInk);
      putFacePx(mp.x, mp.y + 1, mp.depth, mouthInk);
      putFacePx(mp.x + 1, mp.y, mp.depth, mouthInk);
      putFacePx(mp.x + 2, mp.y + 1, mp.depth, mouthInk);
    } else if (face.expression === 'sleep') {
      putFacePx(mp.x, mp.y, mp.depth, mouthInk);
      putFacePx(mp.x, mp.y + 1, mp.depth, mouthInner);
    } else if (face.expression === 'poke' || (face.expression === 'talk' && face.talkOpen > 0.45)) {
      putFacePx(mp.x - 1, mp.y, mp.depth, mouthInk);
      putFacePx(mp.x, mp.y, mp.depth, mouthInner);
      putFacePx(mp.x + 1, mp.y, mp.depth, mouthInk);
      putFacePx(mp.x, mp.y + 1, mp.depth, mouthInk);
    } else if (face.expression === 'joy') {
      const span = eyeSize >= 3 ? 3 : 2;
      for (let dx = -span; dx <= span; dx++) {
        putFacePx(mp.x + dx, mp.y + (Math.abs(dx) === span ? 0 : 1), mp.depth, mouthInk);
      }
    } else {
      const span = eyeSize >= 3 ? 2 : 1;
      for (let dx = -span; dx <= span; dx++) {
        putFacePx(mp.x + dx, mp.y + (Math.abs(dx) === span ? 0 : 1), mp.depth, mouthInk);
      }
    }
  }

  private applyOutlines(
    w: number,
    h: number,
    palette: CompiledPaletteEntry[],
    darkMode: boolean,
  ): void {
    const outPixels: number[] = [];
    const outColors: number[] = [];
    const fallbackOutline = darkMode ? packAbgr(42, 46, 62, 255) : packAbgr(40, 30, 27, 255);

    for (let py = 1; py < h - 1; py++) {
      const row = py * w;
      for (let px = 1; px < w - 1; px++) {
        const idx = row + px;
        const pId = this.partBuf[idx];

        if (pId === 0) {
          let bestDepth = -1e9;
          let outlineCol = 0;

          const n0 = idx - 1;
          const n1 = idx + 1;
          const n2 = idx - w;
          const n3 = idx + w;

          if (
            this.partBuf[n0] !== 0 &&
            (this.flagBuf[n0] & 2) === 0 &&
            this.depthBuf[n0] > bestDepth
          ) {
            bestDepth = this.depthBuf[n0];
            outlineCol = palette[this.matBuf[n0]]?.outline ?? fallbackOutline;
          }
          if (
            this.partBuf[n1] !== 0 &&
            (this.flagBuf[n1] & 2) === 0 &&
            this.depthBuf[n1] > bestDepth
          ) {
            bestDepth = this.depthBuf[n1];
            outlineCol = palette[this.matBuf[n1]]?.outline ?? fallbackOutline;
          }
          if (
            this.partBuf[n2] !== 0 &&
            (this.flagBuf[n2] & 2) === 0 &&
            this.depthBuf[n2] > bestDepth
          ) {
            bestDepth = this.depthBuf[n2];
            outlineCol = palette[this.matBuf[n2]]?.outline ?? fallbackOutline;
          }
          if (
            this.partBuf[n3] !== 0 &&
            (this.flagBuf[n3] & 2) === 0 &&
            this.depthBuf[n3] > bestDepth
          ) {
            bestDepth = this.depthBuf[n3];
            outlineCol = palette[this.matBuf[n3]]?.outline ?? fallbackOutline;
          }

          if (outlineCol !== 0) {
            outPixels.push(idx);
            outColors.push(outlineCol);
          }
        } else if ((this.flagBuf[idx] & 3) === 0) {
          const myDepth = this.depthBuf[idx];
          const neighbors = [idx - 1, idx + 1, idx - w, idx + w];
          for (const ni of neighbors) {
            const nPart = this.partBuf[ni];
            if (
              nPart !== 0 &&
              nPart !== pId &&
              (this.flagBuf[ni] & 2) === 0 &&
              this.depthBuf[ni] - myDepth > 3.2
            ) {
              outPixels.push(idx);
              outColors.push(palette[this.matBuf[ni]]?.outline ?? fallbackOutline);
              break;
            }
          }
        }
      }
    }

    for (let i = 0; i < outPixels.length; i++) {
      this.pixelBuf[outPixels[i]] = outColors[i];
    }
  }
}

export function renderSliceThumbnail(
  canvas: HTMLCanvasElement,
  part: VoxelPart,
  palette: MaterialRamp[],
  zIndex: number,
  darkMode: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const iz = Math.max(0, Math.min(part.sz - 1, zIndex));
  const pad = 2;
  const w = part.sx + pad * 2;
  const h = part.sy + pad * 2;
  canvas.width = w;
  canvas.height = h;

  const img = ctx.createImageData(w, h);
  const buf = new Uint32Array(img.data.buffer);
  const maxId = palette.reduce((m, item) => Math.max(m, item.id), 0);
  const fills = new Uint32Array(maxId + 1);
  const outlines = new Uint32Array(maxId + 1);
  const fallback = darkMode ? packAbgr(42, 46, 62, 255) : packAbgr(42, 31, 28, 255);

  for (const item of palette) {
    const [r, g, b] = hexToRgb(item.colors[2]);
    fills[item.id] = packAbgr(r, g, b, 255);
    const [or, og, ob] = item.outline ? hexToRgb(item.outline) : [42, 31, 28];
    outlines[item.id] = item.outline ? packAbgr(or, og, ob, 255) : fallback;
  }

  const grid = new Uint8Array(w * h);
  for (let iy = 0; iy < part.sy; iy++) {
    for (let ix = 0; ix < part.sx; ix++) {
      const mat = part.voxels[(iz * part.sy + iy) * part.sx + ix];
      if (mat !== 0) {
        const px = ix + pad;
        const py = part.sy - 1 - iy + pad;
        grid[py * w + px] = mat;
        buf[py * w + px] = fills[mat];
      }
    }
  }

  for (let py = 1; py < h - 1; py++) {
    for (let px = 1; px < w - 1; px++) {
      const i = py * w + px;
      if (grid[i] !== 0) continue;
      const n = grid[i - 1] || grid[i + 1] || grid[i - w] || grid[i + w];
      if (n !== 0) {
        buf[i] = outlines[n] || fallback;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
}
