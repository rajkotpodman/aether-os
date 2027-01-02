import React, { useEffect, useRef } from "react";
import type { ChromaKeyMode } from "@/lib/avatarState";

interface ChromaKeyAvatarProps {
  src: string;
  keyMode: ChromaKeyMode;
  threshold?: number;
  className?: string;
}

export const ChromaKeyAvatar: React.FC<ChromaKeyAvatarProps> = ({
  src,
  keyMode,
  threshold = 0.18,
  className = "h-full w-full object-contain",
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (keyMode === "none") return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    let rafId = 0;
    let stopped = false;

    const renderFrame = () => {
      if (stopped) return;
      if (document.hidden) {
        rafId = 0;
        return;
      }
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        // Cap canvas dimensions to keep CPU/RAM ultra-light on 8 GB PCs
        const scale = Math.min(1, 360 / Math.max(video.videoWidth, video.videoHeight));
        const w = Math.max(1, Math.round(video.videoWidth * scale));
        const h = Math.max(1, Math.round(video.videoHeight * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        ctx.drawImage(video, 0, 0, w, h);
        const frame = ctx.getImageData(0, 0, w, h);
        const d = frame.data;
        const threshByte = Math.round(threshold * 255);

        if (keyMode === "green") {
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            const excess = g - Math.max(r, b);
            if (excess > threshByte) {
              d[i + 3] = 0;
            } else if (excess > threshByte * 0.5) {
              const factor = 1 - (excess - threshByte * 0.5) / (threshByte * 0.5 + 1);
              d[i + 3] = Math.round(d[i + 3] * factor);
              d[i + 1] = Math.min(g, Math.max(r, b));
            }
          }
        } else if (keyMode === "white") {
          const whiteMin = 255 - threshByte;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i] > whiteMin && d[i + 1] > whiteMin && d[i + 2] > whiteMin) {
              d[i + 3] = 0;
            }
          }
        }
        ctx.putImageData(frame, 0, 0);
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const onVisibility = () => {
      if (!document.hidden && !stopped && rafId === 0) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [src, keyMode, threshold]);

  if (keyMode === "none") {
    return (
      <video
        src={src}
        autoPlay
        loop
        muted
        playsInline
        className={className}
      />
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <video
        ref={videoRef}
        src={src}
        autoPlay
        loop
        muted
        playsInline
        className="pointer-events-none absolute h-0 w-0 opacity-0"
      />
      <canvas
        ref={canvasRef}
        data-testid="chroma-key-canvas"
        className={className}
      />
    </div>
  );
};
