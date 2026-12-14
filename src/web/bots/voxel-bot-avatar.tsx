import { useEffect, useRef } from 'react';
import { VoxelRasterizer } from './engine/rasterizer.ts';
import type { BotAction, BotSpecies } from './engine/types.ts';

export interface VoxelBotAvatarProps {
  species: BotSpecies;
  action?: BotAction;
  pixelZoom?: number;
  logicalWidth?: number;
  logicalHeight?: number;
  scale?: number;
  interactive?: boolean;
  autoSpin?: boolean;
  staticFrame?: boolean;
  compact?: boolean;
  sliceSeparation?: number;
  darkMode?: boolean;
  fps?: number;
  yaw?: number;
  onYawChange?: (yaw: number) => void;
  onPoke?: () => void;
  onFrameTime?: (ms: number) => void;
  className?: string;
}

export function VoxelBotAvatar({
  species,
  action = 'idle',
  pixelZoom = 5,
  logicalWidth = 72,
  logicalHeight = 64,
  scale = 1.18,
  interactive = false,
  autoSpin = false,
  staticFrame = false,
  compact = false,
  sliceSeparation = 0,
  darkMode = false,
  fps = 24,
  yaw,
  onYawChange,
  onPoke,
  onFrameTime,
  className = '',
}: VoxelBotAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const rasterizerRef = useRef<VoxelRasterizer | null>(null);
  const stateRef = useRef({
    yaw: yaw ?? species.defaultYaw,
    dragging: false,
    dragMoved: false,
    lastX: 0,
    actionStartTime: 0,
    pokeStartTime: -10,
    visible: true,
  });

  const cssWidth = logicalWidth * pixelZoom;
  const cssHeight = logicalHeight * pixelZoom;

  useEffect(() => {
    if (yaw !== undefined) {
      stateRef.current.yaw = yaw;
    } else {
      stateRef.current.yaw = species.defaultYaw;
    }
  }, [species.id, species.defaultYaw, yaw]);

  useEffect(() => {
    stateRef.current.actionStartTime = performance.now() * 0.001;
  }, [action, species.id]);

  useEffect(() => {
    const displayCanvas = canvasRef.current;
    if (!displayCanvas) return;

    const dpr = window.devicePixelRatio || 1;
    const devicePixelScale = Math.max(1, Math.round(pixelZoom * dpr));
    const backingW = logicalWidth * devicePixelScale;
    const backingH = logicalHeight * devicePixelScale;
    displayCanvas.width = backingW;
    displayCanvas.height = backingH;

    const displayCtx = displayCanvas.getContext('2d');
    if (!displayCtx) return;

    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
    }
    const offscreen = offscreenRef.current;
    offscreen.width = logicalWidth;
    offscreen.height = logicalHeight;
    const offCtx = offscreen.getContext('2d');
    if (!offCtx) return;

    if (!rasterizerRef.current) {
      rasterizerRef.current = new VoxelRasterizer();
    }
    const rasterizer = rasterizerRef.current;

    const renderFrame = (t: number, actionElapsed: number, pokeElapsed: number) => {
      const t0 = performance.now();
      const pose = species.buildPose(action, t, actionElapsed, pokeElapsed);
      rasterizer.render(offCtx, species, pose, {
        width: logicalWidth,
        height: logicalHeight,
        yaw: stateRef.current.yaw,
        scale,
        sliceSeparation,
        darkMode,
        showShadow: !compact,
        groundYRatio: compact ? 0.88 : 0.78,
      });
      displayCtx.clearRect(0, 0, backingW, backingH);
      displayCtx.imageSmoothingEnabled = false;
      displayCtx.drawImage(offscreen, 0, 0, logicalWidth, logicalHeight, 0, 0, backingW, backingH);
      return performance.now() - t0;
    };

    if (staticFrame) {
      renderFrame(0.35, 0.35, -10);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        stateRef.current.visible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 },
    );
    observer.observe(displayCanvas);

    let rafId = 0;
    let lastDraw = 0;
    let lastTick = performance.now();
    let frameSampleCounter = 0;
    const frameInterval = 1000 / Math.max(8, Math.min(60, fps));

    const draw = (nowMs: number) => {
      rafId = requestAnimationFrame(draw);
      if (document.visibilityState === 'hidden' || !stateRef.current.visible) {
        lastTick = nowMs;
        return;
      }

      const dt = Math.min(0.08, (nowMs - lastTick) * 0.001);
      lastTick = nowMs;

      if (autoSpin && !stateRef.current.dragging) {
        stateRef.current.yaw += dt * 1.15;
      }

      if (nowMs - lastDraw < frameInterval && !stateRef.current.dragging) {
        return;
      }
      lastDraw = nowMs;

      const t = nowMs * 0.001;
      const actionElapsed = Math.max(0, t - stateRef.current.actionStartTime);
      const pokeElapsed = t - stateRef.current.pokeStartTime;

      const elapsed = renderFrame(t, actionElapsed, pokeElapsed);

      frameSampleCounter++;
      if (onFrameTime && frameSampleCounter % 12 === 0) {
        onFrameTime(elapsed);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [
    species,
    action,
    pixelZoom,
    logicalWidth,
    logicalHeight,
    scale,
    autoSpin,
    staticFrame,
    compact,
    sliceSeparation,
    darkMode,
    fps,
    onFrameTime,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stateRef.current.dragging = true;
    stateRef.current.dragMoved = false;
    stateRef.current.lastX = e.clientX;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !stateRef.current.dragging) return;
    const dx = e.clientX - stateRef.current.lastX;
    if (Math.abs(dx) > 2) {
      stateRef.current.dragMoved = true;
    }
    stateRef.current.lastX = e.clientX;
    stateRef.current.yaw += dx * 0.015;
    onYawChange?.(stateRef.current.yaw);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !stateRef.current.dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasTap = !stateRef.current.dragMoved;
    stateRef.current.dragging = false;
    if (wasTap) {
      stateRef.current.pokeStartTime = performance.now() * 0.001;
      onPoke?.();
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        width: `${cssWidth}px`,
        height: `${cssHeight}px`,
        imageRendering: 'pixelated',
        cursor: interactive ? 'grab' : 'default',
        touchAction: interactive ? 'none' : 'auto',
      }}
      className={className}
    />
  );
}
