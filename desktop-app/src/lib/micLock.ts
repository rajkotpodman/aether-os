export type MicOwner = "none" | "live_talk" | "voice_input" | "wake_word";

let currentOwner: MicOwner = "none";

export function getActiveMicOwner(): MicOwner {
  return currentOwner;
}

export function acquireMicLock(owner: Exclude<MicOwner, "none">): boolean {
  if (currentOwner !== "none" && currentOwner !== owner) {
    // Live Talk and Voice Input pre-empt Wake Word immediately
    if (currentOwner === "wake_word") {
      currentOwner = owner;
      broadcastMicState(true, owner);
      return true;
    }
    return false;
  }
  currentOwner = owner;
  broadcastMicState(true, owner);
  return true;
}

export function releaseMicLock(owner: Exclude<MicOwner, "none">): void {
  if (currentOwner === owner) {
    currentOwner = "none";
    broadcastMicState(false, "none");
  }
}

export function forceReleaseMicLock(): void {
  currentOwner = "none";
  broadcastMicState(false, "none");
}

function broadcastMicState(active: boolean, owner: MicOwner): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("speakoflow:recording-state", {
      detail: { active, owner },
    }),
  );
}
