import React from "react";
import type { AvatarLiveState } from "@/lib/avatarState";

const STATE_PALETTE: Record<
  AvatarLiveState,
  { core: string; ring: string; glow: string; label: string }
> = {
  idle: {
    core: "from-cyan-400 via-sky-500 to-indigo-600",
    ring: "border-cyan-400/40",
    glow: "rgba(34, 211, 238, 0.35)",
    label: "IDLE",
  },
  listening: {
    core: "from-emerald-400 via-teal-400 to-cyan-500",
    ring: "border-emerald-400/60",
    glow: "rgba(52, 211, 153, 0.48)",
    label: "LISTENING",
  },
  thinking: {
    core: "from-violet-400 via-indigo-500 to-cyan-400",
    ring: "border-violet-400/60",
    glow: "rgba(139, 92, 246, 0.48)",
    label: "THINKING",
  },
  speaking: {
    core: "from-sky-300 via-cyan-400 to-teal-400",
    ring: "border-sky-300/75",
    glow: "rgba(56, 189, 248, 0.58)",
    label: "SPEAKING",
  },
  USER_CONTROL: {
    core: "from-amber-400 via-orange-500 to-rose-500",
    ring: "border-amber-400/70",
    glow: "rgba(251, 191, 36, 0.48)",
    label: "HALTED",
  },
};

export const HologramOrb: React.FC<{
  state: AvatarLiveState;
  className?: string;
  compact?: boolean;
}> = ({ state, className = "", compact = false }) => {
  const pal = STATE_PALETTE[state] ?? STATE_PALETTE.idle;
  const isActive = state === "listening" || state === "speaking" || state === "thinking";

  return (
    <div
      className={`relative flex h-full w-full items-center justify-center select-none ${className}`}
    >
      {/* Outer orbital halo */}
      <div
        className={`absolute rounded-full border ${pal.ring} transition-all duration-500 ${
          state === "thinking"
            ? "animate-spin"
            : isActive
              ? "animate-pulse"
              : ""
        }`}
        style={{
          width: compact ? "78%" : "82%",
          height: compact ? "78%" : "82%",
          boxShadow: `0 0 40px ${pal.glow}, inset 0 0 24px ${pal.glow}`,
        }}
      />

      {/* Secondary counter-rotating dashed ring */}
      <div
        className={`absolute rounded-full border border-dashed ${pal.ring} opacity-60`}
        style={{
          width: compact ? "64%" : "68%",
          height: compact ? "64%" : "68%",
          animation:
            state === "speaking"
              ? "spin 4s linear infinite reverse"
              : state === "thinking"
                ? "spin 2.4s linear infinite reverse"
                : "spin 14s linear infinite reverse",
        }}
      />

      {/* Core spatial sphere */}
      <div
        className={`relative flex items-center justify-center rounded-full bg-gradient-to-br ${pal.core} shadow-2xl transition-transform duration-300 ${
          state === "speaking"
            ? "scale-105"
            : state === "listening"
              ? "scale-103"
              : "scale-100"
        }`}
        style={{
          width: compact ? "48%" : "52%",
          height: compact ? "48%" : "52%",
          boxShadow: `0 0 36px ${pal.glow}, inset 0 2px 12px rgba(255,255,255,0.45)`,
        }}
      >
        {/* Specular highlight */}
        <div className="pointer-events-none absolute top-[12%] left-[18%] h-[28%] w-[44%] rounded-full bg-white/35 blur-[2px]" />

        {/* Audio / neural bars inside core */}
        <div className="flex items-center gap-1">
          {[0.45, 0.85, 1, 0.7, 0.45].map((h, idx) => (
            <span
              key={idx}
              className={`w-1 rounded-full bg-white/90 transition-all duration-150 ${
                state === "speaking"
                  ? "animate-bounce"
                  : state === "listening"
                    ? "animate-pulse"
                    : ""
              }`}
              style={{
                height: compact
                  ? `${Math.round(h * (isActive ? 22 : 12))}px`
                  : `${Math.round(h * (isActive ? 30 : 14))}px`,
                animationDelay: `${idx * 90}ms`,
              }}
            />
          ))}
        </div>
      </div>

      {/* Bottom state pill */}
      {!compact && (
        <span className="absolute bottom-3 rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.14em] text-white/90 backdrop-blur-md">
          {pal.label}
        </span>
      )}
    </div>
  );
};
