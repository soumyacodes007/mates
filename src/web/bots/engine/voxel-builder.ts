import type { VoxelPart, VoxelSample } from './types.ts';

export const FLAG_EMISSIVE = 1;
export const FLAG_NO_OUTLINE = 2;

export class VoxelVolumeBuilder {
  readonly id: number;
  readonly key: string;
  readonly label: string;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly voxels: Uint8Array;
  readonly flags: Uint8Array;

  constructor(
    id: number,
    key: string,
    label: string,
    sx: number,
    sy: number,
    sz: number,
    ox: number,
    oy: number,
    oz: number,
  ) {
    this.id = id;
    this.key = key;
    this.label = label;
    this.sx = sx;
    this.sy = sy;
    this.sz = sz;
    this.ox = ox;
    this.oy = oy;
    this.oz = oz;
    const total = sx * sy * sz;
    this.voxels = new Uint8Array(total);
    this.flags = new Uint8Array(total);
  }

  private idx(x: number, y: number, z: number): number {
    return (z * this.sy + y) * this.sx + x;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && x < this.sx && y >= 0 && y < this.sy && z >= 0 && z < this.sz;
  }

  fillFn(
    fn: (
      x: number,
      y: number,
      z: number,
      currentMat: number,
    ) => { mat: number; flag?: number } | null,
  ): void {
    for (let iz = 0; iz < this.sz; iz++) {
      const z = iz - this.oz;
      for (let iy = 0; iy < this.sy; iy++) {
        const y = iy - this.oy;
        for (let ix = 0; ix < this.sx; ix++) {
          const x = ix - this.ox;
          const i = this.idx(ix, iy, iz);
          const res = fn(x, y, z, this.voxels[i]);
          if (res !== null) {
            this.voxels[i] = res.mat;
            if (res.flag !== undefined) {
              this.flags[i] = res.flag;
            }
          }
        }
      }
    }
  }

  fillEllipsoid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    mat: number,
    flag = 0,
  ): void {
    const invRx = 1 / rx;
    const invRy = 1 / ry;
    const invRz = 1 / rz;
    const minX = Math.max(0, Math.floor(cx - rx + this.ox));
    const maxX = Math.min(this.sx - 1, Math.ceil(cx + rx + this.ox));
    const minY = Math.max(0, Math.floor(cy - ry + this.oy));
    const maxY = Math.min(this.sy - 1, Math.ceil(cy + ry + this.oy));
    const minZ = Math.max(0, Math.floor(cz - rz + this.oz));
    const maxZ = Math.min(this.sz - 1, Math.ceil(cz + rz + this.oz));

    for (let iz = minZ; iz <= maxZ; iz++) {
      const dz = (iz - this.oz - cz) * invRz;
      const dz2 = dz * dz;
      for (let iy = minY; iy <= maxY; iy++) {
        const dy = (iy - this.oy - cy) * invRy;
        const dy2 = dy * dy;
        if (dz2 + dy2 > 1) continue;
        for (let ix = minX; ix <= maxX; ix++) {
          const dx = (ix - this.ox - cx) * invRx;
          if (dx * dx + dy2 + dz2 <= 1) {
            const i = this.idx(ix, iy, iz);
            this.voxels[i] = mat;
            this.flags[i] = flag;
          }
        }
      }
    }
  }

  fillCapsule(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    r0: number,
    r1: number,
    mat: number,
    flag = 0,
  ): void {
    const abx = x1 - x0;
    const aby = y1 - y0;
    const abz = z1 - z0;
    const lenSq = abx * abx + aby * aby + abz * abz || 1;
    const maxR = Math.max(r0, r1);
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - maxR + this.ox));
    const maxX = Math.min(this.sx - 1, Math.ceil(Math.max(x0, x1) + maxR + this.ox));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - maxR + this.oy));
    const maxY = Math.min(this.sy - 1, Math.ceil(Math.max(y0, y1) + maxR + this.oy));
    const minZ = Math.max(0, Math.floor(Math.min(z0, z1) - maxR + this.oz));
    const maxZ = Math.min(this.sz - 1, Math.ceil(Math.max(z0, z1) + maxR + this.oz));

    for (let iz = minZ; iz <= maxZ; iz++) {
      const z = iz - this.oz;
      for (let iy = minY; iy <= maxY; iy++) {
        const y = iy - this.oy;
        for (let ix = minX; ix <= maxX; ix++) {
          const x = ix - this.ox;
          const t = Math.max(
            0,
            Math.min(1, ((x - x0) * abx + (y - y0) * aby + (z - z0) * abz) / lenSq),
          );
          const px = x0 + abx * t;
          const py = y0 + aby * t;
          const pz = z0 + abz * t;
          const r = r0 + (r1 - r0) * t;
          const dx = x - px;
          const dy = y - py;
          const dz = z - pz;
          if (dx * dx + dy * dy + dz * dz <= r * r) {
            const i = this.idx(ix, iy, iz);
            this.voxels[i] = mat;
            this.flags[i] = flag;
          }
        }
      }
    }
  }

  build(): VoxelPart {
    const surface: VoxelSample[] = [];
    const all: VoxelSample[] = [];
    const total = this.sx * this.sy * this.sz;
    const nxBuf = new Float32Array(total);
    const nyBuf = new Float32Array(total);
    const nzBuf = new Float32Array(total);

    let minX = this.sx;
    let maxX = -1;
    let minY = this.sy;
    let maxY = -1;
    let minZ = this.sz;
    let maxZ = -1;

    const isSolid = (ix: number, iy: number, iz: number): boolean => {
      if (ix < 0 || ix >= this.sx || iy < 0 || iy >= this.sy || iz < 0 || iz >= this.sz) {
        return false;
      }
      return this.voxels[this.idx(ix, iy, iz)] !== 0;
    };

    for (let iz = 0; iz < this.sz; iz++) {
      for (let iy = 0; iy < this.sy; iy++) {
        for (let ix = 0; ix < this.sx; ix++) {
          const i = this.idx(ix, iy, iz);
          const mat = this.voxels[i];
          if (mat === 0) continue;

          if (ix < minX) minX = ix;
          if (ix > maxX) maxX = ix;
          if (iy < minY) minY = iy;
          if (iy > maxY) maxY = iy;
          if (iz < minZ) minZ = iz;
          if (iz > maxZ) maxZ = iz;

          const exposed =
            !isSolid(ix + 1, iy, iz) ||
            !isSolid(ix - 1, iy, iz) ||
            !isSolid(ix, iy + 1, iz) ||
            !isSolid(ix, iy - 1, iz) ||
            !isSolid(ix, iy, iz + 1) ||
            !isSolid(ix, iy, iz - 1);

          let nx = 0;
          let ny = 0;
          let nz = 0;
          for (let dz = -2; dz <= 2; dz++) {
            for (let dy = -2; dy <= 2; dy++) {
              for (let dx = -2; dx <= 2; dx++) {
                if (dx === 0 && dy === 0 && dz === 0) continue;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 > 5) continue;
                if (!isSolid(ix + dx, iy + dy, iz + dz)) {
                  const w = 1 / Math.hypot(dx, dy, dz);
                  nx += dx * w;
                  ny += dy * w;
                  nz += dz * w;
                }
              }
            }
          }
          const nLen = Math.hypot(nx, ny, nz);
          if (nLen > 0.0001) {
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;
          } else {
            nz = 1;
          }

          nxBuf[i] = nx;
          nyBuf[i] = ny;
          nzBuf[i] = nz;

          const fl = this.flags[i];
          const sample: VoxelSample = {
            x: ix - this.ox,
            y: iy - this.oy,
            z: iz - this.oz,
            mat,
            nx,
            ny,
            nz,
            emissive: (fl & FLAG_EMISSIVE) !== 0,
            noOutline: (fl & FLAG_NO_OUTLINE) !== 0,
          };

          all.push(sample);
          if (exposed) {
            surface.push(sample);
          }
        }
      }
    }

    return {
      id: this.id,
      key: this.key,
      label: this.label,
      sx: this.sx,
      sy: this.sy,
      sz: this.sz,
      ox: this.ox,
      oy: this.oy,
      oz: this.oz,
      voxels: this.voxels,
      flags: this.flags,
      nxBuf,
      nyBuf,
      nzBuf,
      minX: minX <= maxX ? minX - this.ox : 0,
      maxX: minX <= maxX ? maxX - this.ox : 0,
      minY: minY <= maxY ? minY - this.oy : 0,
      maxY: minY <= maxY ? maxY - this.oy : 0,
      minZ: minZ <= maxZ ? minZ - this.oz : 0,
      maxZ: minZ <= maxZ ? maxZ - this.oz : 0,
      surface,
      all,
    };
  }
}

export function hash3(x: number, y: number, z: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
