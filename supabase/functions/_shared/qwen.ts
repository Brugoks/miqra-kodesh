// Qwen (Alibaba Cloud Model Studio / DashScope) as the app's default text model.
//
// DashScope speaks the OpenAI chat-completions dialect. The international
// endpoint is the one our key is issued for; the mainland and US endpoints
// reject it with 401, so the base is fixed unless QWEN_BASE_URL says otherwise.
//
// Most text features were written against Gemini's generateContent shape and
// read `candidates[0].content.parts[0].text` / `usageMetadata` back out.
// `generateContent` keeps that contract: it takes the Gemini request body,
// asks Qwen, and hands back a Response whose JSON is Gemini-shaped, so each
// function only swaps the `fetch(GEMINI_URL, ...)` line. If Qwen fails (or is
// not configured) and a Gemini key exists, the same body goes to Gemini as it
// always did — the switch degrades to the old behaviour, never to an outage.
//
// Nothing here touches `Deno` at import time; callers pass `env`, which keeps
// the module importable from vitest (src/lib/qwenProvider.test.js).

export const QWEN_DEFAULT_BASE = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
export const QWEN_DEFAULT_MODEL = 'qwen-flash';
export const GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash-lite';

export type Env = (key: string) => string | undefined;
type Fetch = typeof fetch;
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

const geminiUrl = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

export function qwenConfigured(env: Env) {
  return Boolean(env('QWEN_API_KEY')?.trim());
}

/** The Qwen model a feature uses: its own override secret, then QWEN_MODEL, then qwen-flash. */
export function qwenModel(env: Env, overrideKey?: string) {
  return (overrideKey && env(overrideKey)?.trim()) || env('QWEN_MODEL')?.trim() || QWEN_DEFAULT_MODEL;
}

/**
 * The model name that will answer, for cache keys and usage telemetry. Cache
 * keys embed it so that switching provider or model never serves an answer
 * written by the previous one.
 */
export function textModelName(env: Env, overrideKey?: string) {
  return qwenConfigured(env) ? qwenModel(env, overrideKey) : GEMINI_FALLBACK_MODEL;
}

function partsText(content: any): string {
  return (content?.parts ?? []).map((part: any) => part?.text ?? '').join('');
}

/**
 * Gemini generateContent body → OpenAI chat body. JSON mode on DashScope is
 * `json_object` (it does not enforce a schema), so a responseSchema becomes an
 * instruction in the system message; that also satisfies DashScope's rule that
 * a json_object request must mention JSON somewhere in the messages.
 */
export function geminiToChat(body: any, model: string) {
  const config = body?.generationConfig ?? {};
  const json = config.responseMimeType === 'application/json';
  const system = [partsText(body?.systemInstruction)];
  if (json) {
    system.push(config.responseSchema
      ? `Respond with a single JSON value matching this JSON Schema, and nothing else:\n${JSON.stringify(config.responseSchema)}`
      : 'Respond with valid JSON only, no markdown fences.');
  }
  const messages: ChatMessage[] = [];
  const systemText = system.filter(Boolean).join('\n\n');
  if (systemText) messages.push({ role: 'system', content: systemText });
  for (const turn of body?.contents ?? []) {
    messages.push({ role: turn?.role === 'model' ? 'assistant' : 'user', content: partsText(turn) });
  }
  const chat: Record<string, unknown> = { model, messages, stream: false, enable_thinking: false };
  if (typeof config.temperature === 'number') chat.temperature = config.temperature;
  if (typeof config.maxOutputTokens === 'number') chat.max_tokens = config.maxOutputTokens;
  if (json) chat.response_format = { type: 'json_object' };
  return chat;
}

/** OpenAI chat response → the slice of a Gemini response our functions read. */
export function chatToGemini(data: any) {
  const content = data?.choices?.[0]?.message?.content;
  const text = typeof content === 'string' ? content : '';
  const usage = data?.usage ?? {};
  return {
    candidates: [{ content: { parts: [{ text }], role: 'model' } }],
    usageMetadata: {
      promptTokenCount: usage.prompt_tokens ?? null,
      candidatesTokenCount: usage.completion_tokens ?? null,
      totalTokenCount: usage.total_tokens ?? null,
    },
    modelVersion: data?.model,
  };
}

/** POST an OpenAI-style chat body to DashScope. Returns the raw Response. */
export async function qwenChat(chat: Record<string, unknown>, env: Env, fetchImpl: Fetch = fetch) {
  const base = (env('QWEN_BASE_URL')?.trim() || QWEN_DEFAULT_BASE).replace(/\/$/, '');
  return await fetchImpl(`${base}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('QWEN_API_KEY')!.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(chat),
  });
}

function jsonResponseOf(payload: unknown, status: number) {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

export type GenerateResult = { res: Response; provider: 'qwen' | 'gemini'; model: string };

/**
 * Drop-in for `fetch(GEMINI_URL, { body: JSON.stringify(body) })`: Qwen first,
 * Gemini on failure. `res` always carries a Gemini-shaped JSON body (or an
 * `{ error: { message } }` body on failure, which both providers use).
 */
export async function generateContent(
  body: any,
  { env, overrideKey, fetchImpl = fetch }: { env: Env; overrideKey?: string; fetchImpl?: Fetch },
): Promise<GenerateResult> {
  let qwenFailure: { status: number; payload: unknown } | null = null;

  if (qwenConfigured(env)) {
    const model = qwenModel(env, overrideKey);
    try {
      const res = await qwenChat(geminiToChat(body, model), env, fetchImpl);
      const raw = await res.text();
      let data: any = null;
      try { data = JSON.parse(raw); } catch { /* treated as a failure below */ }
      if (res.ok && data?.choices?.[0]?.message?.content) {
        return { res: jsonResponseOf(chatToGemini(data), 200), provider: 'qwen', model: data?.model || model };
      }
      qwenFailure = {
        status: res.ok ? 502 : res.status,
        payload: data?.error ? data : { error: { message: raw || `Qwen responded with ${res.status}` } },
      };
    } catch (err) {
      qwenFailure = { status: 502, payload: { error: { message: `Qwen request failed: ${(err as Error).message}` } } };
    }
    console.warn('Qwen failed; trying Gemini fallback', qwenFailure.status);
  }

  const geminiKey = env('GEMINI_API_KEY')?.trim();
  if (geminiKey) {
    const res = await fetchImpl(geminiUrl(GEMINI_FALLBACK_MODEL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
      body: JSON.stringify(body),
    });
    return { res, provider: 'gemini', model: GEMINI_FALLBACK_MODEL };
  }

  if (qwenFailure) {
    return { res: jsonResponseOf(qwenFailure.payload, qwenFailure.status), provider: 'qwen', model: qwenModel(env, overrideKey) };
  }
  return {
    res: jsonResponseOf({ error: { message: 'No text model configured: set QWEN_API_KEY (or GEMINI_API_KEY).' } }, 503),
    provider: 'qwen',
    model: QWEN_DEFAULT_MODEL,
  };
}

/** Pull the first array out of a JSON reply: json_object mode wraps arrays in an object. */
export function firstArray(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    for (const value of Object.values(parsed as Record<string, unknown>)) {
      if (Array.isArray(value)) return value;
    }
  }
  return null;
}

// ── Images ─────────────────────────────────────────────────────────────────
// Image models live on DashScope's native API, not the OpenAI-compatible one.
// qwen-image-2.0 (and z-image-turbo) answer synchronously with a signed URL to
// a PNG that expires in a day; image-proxy downloads it and re-encodes it.

export const QWEN_NATIVE_BASE = 'https://dashscope-intl.aliyuncs.com/api/v1';
export const QWEN_IMAGE_DEFAULT_MODEL = 'qwen-image-2.0';
const QWEN_IMAGE_NEGATIVE = 'text, letters, words, captions, watermark, signature, logo, deformed hands, extra fingers';

export function qwenImageModel(env: Env) {
  return env('QWEN_IMAGE_MODEL')?.trim() || QWEN_IMAGE_DEFAULT_MODEL;
}

/** URL and body for one square image. Seeds outside DashScope's range are folded into it. */
export function qwenImageRequest(prompt: string, seed: unknown, env: Env) {
  const base = (env('QWEN_NATIVE_BASE_URL')?.trim() || QWEN_NATIVE_BASE).replace(/\/$/, '');
  const parameters: Record<string, unknown> = {
    size: '1024*1024', n: 1, watermark: false, prompt_extend: false, negative_prompt: QWEN_IMAGE_NEGATIVE,
  };
  const n = Number(seed);
  if (Number.isFinite(n)) parameters.seed = Math.abs(Math.trunc(n)) % 2147483647;
  return {
    url: `${base}/services/aigc/multimodal-generation/generation`,
    body: {
      model: qwenImageModel(env),
      input: { messages: [{ role: 'user', content: [{ text: prompt }] }] },
      parameters,
    },
  };
}

/** The image URL in a DashScope multimodal reply, or null. */
export function qwenImageUrl(data: any): string | null {
  const parts = data?.output?.choices?.[0]?.message?.content;
  const url = Array.isArray(parts) ? parts.find((part: any) => typeof part?.image === 'string')?.image : null;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}
