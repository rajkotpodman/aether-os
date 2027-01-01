import { redactSecrets } from "./agentSafety.ts";

export type ContinuousTaskStatus = "active" | "paused" | "completed";

export interface ContinuousTask {
  id: string;
  title: string;
  goal: string;
  status: ContinuousTaskStatus;
  stepsCompleted: string[];
  softwareUsed: string[];
  filesAndUrlsTouched: string[];
  nextSuggestedActions: string[];
  updatedAt: string;
}

export interface ContinuousTaskState {
  activeTaskId: string | null;
  tasks: ContinuousTask[];
}

export function generateNextStepSuggestions(
  task: Pick<ContinuousTask, "goal" | "stepsCompleted" | "softwareUsed">,
  lang: "en" | "hi" | "gu" = "en",
): string[] {
  const used = task.softwareUsed.join(" ").toLowerCase();
  if (lang === "hi") {
    return [
      used.includes("n8n") ? "इस वर्कफ़्लो को n8n में टेस्ट और एक्टिवेट करें" : "इस काम को n8n ऑटोमेशन से जोड़ें",
      "ब्राउज़र (Chrome CDP) में इसका लाइव रिज़ल्ट जाँचें",
      "इसे दोबारा इस्तेमाल के लिए Playbook फ़ाइल के रूप में सेव करें",
    ];
  }
  if (lang === "gu") {
    return [
      used.includes("n8n") ? "આ વર્કફ્લોને n8n માં ટેસ્ટ અને એક્ટિવેટ કરો" : "આ કાર્યને n8n ઓટોમેશન સાથે જોડો",
      "Chrome CDP માં તેનું લાઇવ પરિણામ તપાસો",
      "ફરીથી વાપરવા માટે Playbook ફાઇલ તરીકે સેવ કરો",
    ];
  }
  return [
    used.includes("n8n") ? "Test & activate this workflow in n8n" : "Connect this task to an n8n workflow",
    used.includes("browser") ? "Inspect DOM or capture screenshot in Chrome CDP" : "Verify the result in Chrome CDP (:9222)",
    "Save this completed sequence as a standalone Playbook file",
  ];
}

export function formatContinuousTaskContext(state: ContinuousTaskState): string {
  if (!state.activeTaskId) return "";
  const task = state.tasks.find((t) => t.id === state.activeTaskId && t.status === "active");
  if (!task) return "";
  const recentSteps = task.stepsCompleted.slice(-5).map((s) => redactSecrets(s)).join(" -> ");
  return (
    `[Active Continuous Task: "${redactSecrets(task.title)}" | Goal: ${redactSecrets(task.goal)} | ` +
    `Completed (${task.stepsCompleted.length}): ${recentSteps || "none"} | ` +
    `Software: ${task.softwareUsed.join(", ") || "none"}]`
  );
}
