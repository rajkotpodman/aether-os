import type { WebAiConnector } from "./customRegistry.ts";

export const DEFAULT_WEB_AI_TEMPLATES: WebAiConnector[] = [
  {
    id: "webai-chatgpt",
    name: "ChatGPT Web (No API)",
    categoryId: "assistant",
    url: "https://chatgpt.com/",
    promptSelector: "#prompt-textarea, textarea[data-id='root']",
    submitSelector: "button[data-testid='send-button']",
    submitByEnter: true,
    resultSelector: "[data-message-author-role='assistant'] .markdown",
    generatingIndicatorSelector: "button[data-testid='stop-button']",
    timeoutMs: 90000,
    responseMode: "text",
  },
  {
    id: "webai-claude",
    name: "Claude Web (No API)",
    categoryId: "assistant",
    url: "https://claude.ai/new",
    promptSelector: "div[contenteditable='true'].ProseMirror",
    submitSelector: "button[aria-label='Send message'], button[aria-label='Send Message']",
    submitByEnter: true,
    resultSelector: "[data-testid='assistant-message'], .font-claude-message",
    generatingIndicatorSelector: "button[aria-label='Stop response']",
    timeoutMs: 90000,
    responseMode: "text",
  },
  {
    id: "webai-gemini",
    name: "Gemini Web (No API)",
    categoryId: "assistant",
    url: "https://gemini.google.com/app",
    promptSelector: "rich-textarea div[contenteditable='true'], div[role='textbox']",
    submitSelector: "button[aria-label='Send message']",
    submitByEnter: true,
    resultSelector: "message-content .markdown, model-response",
    timeoutMs: 90000,
    responseMode: "text",
  },
  {
    id: "webai-perplexity",
    name: "Perplexity Web (No API)",
    categoryId: "assistant",
    url: "https://www.perplexity.ai/",
    promptSelector: "textarea[placeholder*='Ask'], div[contenteditable='true']",
    submitSelector: "button[aria-label='Submit']",
    submitByEnter: true,
    resultSelector: ".prose",
    timeoutMs: 90000,
    responseMode: "text",
  },
  {
    id: "webai-notebooklm",
    name: "NotebookLM (No API)",
    categoryId: "vision",
    url: "https://notebooklm.google.com/",
    promptSelector: "textarea[aria-label*='Query'], textarea",
    submitSelector: "button[aria-label='Submit']",
    submitByEnter: true,
    resultSelector: ".chat-message-content",
    timeoutMs: 90000,
    responseMode: "text",
  },
  {
    id: "webai-suno",
    name: "Suno Web (Music Gen)",
    categoryId: "image_gen",
    url: "https://suno.com/create",
    promptSelector: "textarea[placeholder*='song'], textarea",
    submitSelector: "button:has-text('Create')",
    submitByEnter: false,
    resultSelector: "audio, [data-testid='song-row']",
    mediaSelector: "audio[src]",
    timeoutMs: 120000,
    responseMode: "audio",
  },
  {
    id: "webai-kling",
    name: "Kling AI (Video Gen)",
    categoryId: "video_gen",
    url: "https://klingai.com/text-to-video",
    promptSelector: "textarea",
    submitSelector: "button[type='submit']",
    submitByEnter: false,
    resultSelector: "video",
    mediaSelector: "video[src]",
    timeoutMs: 150000,
    responseMode: "video",
  },
];

const CHALLENGE_PATTERNS = [
  /verify you are human/i,
  /cloudflare/i,
  /turnstile/i,
  /recaptcha/i,
  /hcaptcha/i,
  /sign in to continue/i,
  /log in to continue/i,
  /create your account/i,
];

export function detectWebAiHandoff(
  pageTextSnippet: string,
  promptElementFound: boolean,
): { handoffRequired: boolean; reason: string } {
  const snippet = (pageTextSnippet ?? "").slice(0, 3000);
  for (const re of CHALLENGE_PATTERNS) {
    if (re.test(snippet)) {
      return {
        handoffRequired: true,
        reason: "Login or Captcha/Turnstile challenge detected on page.",
      };
    }
  }
  if (!promptElementFound) {
    return {
      handoffRequired: true,
      reason: "Prompt input selector not found (page may require login or selector update).",
    };
  }
  return { handoffRequired: false, reason: "" };
}

/**
 * Generates a lightweight, self-cleaning JS overlay script for Chrome CDP
 * "Teach Once" 3-click selector recording:
 * 1) Prompt Input -> 2) Send Button -> 3) Response/Result Area
 */
export function buildTeachOnceOverlayScript(): string {
  return `(() => {
  if (window.__aetherTeachCleanup) { try { window.__aetherTeachCleanup(); } catch {} }
  const steps = ['1/3: Click the PROMPT INPUT box', '2/3: Click the SEND / SUBMIT button', '3/3: Click the RESPONSE / RESULT area'];
  const picked = { promptSelector: '', submitSelector: '', resultSelector: '' };
  let idx = 0;

  const banner = document.createElement('div');
  banner.id = '__aether_teach_banner';
  Object.assign(banner.style, {
    position: 'fixed', top: '12px', right: '12px', zIndex: '2147483647',
    background: '#0f172a', color: '#f8fafc', padding: '10px 14px',
    borderRadius: '10px', border: '2px solid #38bdf8', fontFamily: 'sans-serif',
    fontSize: '13px', boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
  });
  banner.textContent = 'AetherOS Teach Once — ' + steps[0];
  document.body.appendChild(banner);

  function buildSelector(el) {
    if (!el || el === document.body) return 'body';
    if (el.id) return '#' + CSS.escape(el.id);
    const tid = el.getAttribute('data-testid');
    if (tid) return '[data-testid="' + tid.replace(/"/g, '\\"') + '"]';
    const aria = el.getAttribute('aria-label');
    if (aria) return el.tagName.toLowerCase() + '[aria-label="' + aria.replace(/"/g, '\\"') + '"]';
    const role = el.getAttribute('role');
    if (role) return el.tagName.toLowerCase() + '[role="' + role + '"]';
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && parts.length < 4) {
      let tag = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length > 0) {
        const cls = Array.from(cur.classList).filter((c) => !/^(hover|focus|active)/.test(c)).slice(0, 2);
        if (cls.length) tag += '.' + cls.map((c) => CSS.escape(c)).join('.');
      }
      parts.unshift(tag);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  const onClick = (ev) => {
    if (ev.target && ev.target.id === '__aether_teach_banner') return;
    ev.preventDefault();
    ev.stopPropagation();
    const sel = buildSelector(ev.target);
    if (idx === 0) picked.promptSelector = sel;
    else if (idx === 1) picked.submitSelector = sel;
    else if (idx === 2) picked.resultSelector = sel;
    idx += 1;
    if (idx < 3) {
      banner.textContent = 'AetherOS Teach Once — ' + steps[idx];
    } else {
      window.__aetherTeachResult = { done: true, ...picked };
      banner.textContent = 'AetherOS Teach Once — Captured! Returning to AetherOS...';
      setTimeout(() => cleanup(), 1200);
    }
  };

  function cleanup() {
    document.removeEventListener('click', onClick, true);
    banner.remove();
  }
  window.__aetherTeachResult = { done: false, ...picked };
  window.__aetherTeachCleanup = cleanup;
  document.addEventListener('click', onClick, true);
  return true;
})()`;
}
