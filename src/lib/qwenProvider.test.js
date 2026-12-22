import { describe, expect, it, vi } from 'vitest';
import {
  GEMINI_FALLBACK_MODEL, QWEN_DEFAULT_BASE, chatToGemini, firstArray, generateContent, geminiToChat,
  qwenImageRequest, qwenImageUrl, qwenModel, textModelName,
} from '../../supabase/functions/_shared/qwen.ts';

const envOf = (vars) => (key) => vars[key];
const geminiBody = {
  systemInstruction: { parts: [{ text: 'Be careful.' }] },
  contents: [{ parts: [{ text: 'Explain John 3:16' }] }],
  generationConfig: { temperature: 0.2, maxOutputTokens: 900, responseMimeType: 'application/json', responseSchema: { type: 'OBJECT' } },
};
const qwenReply = (content, status = 200) => new Response(JSON.stringify(status === 200
  ? { model: 'qwen-flash', choices: [{ message: { content } }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } }
  : { error: { message: 'throttled' } }), { status });
const geminiReply = (text) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));

describe('Gemini body → Qwen chat body', () => {
  it('carries the system text, the prompt, sampling and JSON mode, with the schema as an instruction', () => {
    const chat = geminiToChat(geminiBody, 'qwen-flash');
    expect(chat).toMatchObject({ model: 'qwen-flash', temperature: 0.2, max_tokens: 900, response_format: { type: 'json_object' }, enable_thinking: false, stream: false });
    expect(chat.messages[0].role).toBe('system');
    expect(chat.messages[0].content).toContain('Be careful.');
    // DashScope refuses json_object unless the messages mention JSON.
    expect(chat.messages[0].content).toMatch(/JSON/);
    expect(chat.messages[0].content).toContain('{"type":"OBJECT"}');
    expect(chat.messages[1]).toEqual({ role: 'user', content: 'Explain John 3:16' });
  });

  it('leaves plain-text requests out of JSON mode and adds no empty system turn', () => {
    const chat = geminiToChat({ contents: [{ parts: [{ text: 'hi' }] }], generationConfig: { temperature: 0.65 } }, 'qwen-plus');
    expect(chat.response_format).toBeUndefined();
    expect(chat.messages).toEqual([{ role: 'user', content: 'hi' }]);
  });

  it('reads a Qwen reply back in the Gemini shape the functions parse', () => {
    const shaped = chatToGemini({ choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } });
    expect(shaped.candidates[0].content.parts[0].text).toBe('{"a":1}');
    expect(shaped.usageMetadata).toEqual({ promptTokenCount: 3, candidatesTokenCount: 2, totalTokenCount: 5 });
  });
});

describe('generateContent', () => {
  it('asks Qwen on the international endpoint and returns a Gemini-shaped response', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(qwenReply('{"ok":true}'));
    const { res, provider, model } = await generateContent(geminiBody, { env: envOf({ QWEN_API_KEY: 'sk-q' }), fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe(`${QWEN_DEFAULT_BASE}/chat/completions`);
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer sk-q');
    expect([provider, model, res.status]).toEqual(['qwen', 'qwen-flash', 200]);
    expect((await res.json()).candidates[0].content.parts[0].text).toBe('{"ok":true}');
  });

  it('falls back to Gemini with the original body when Qwen fails', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(qwenReply('', 429)).mockResolvedValueOnce(geminiReply('from gemini'));
    const { res, provider, model } = await generateContent(geminiBody, { env: envOf({ QWEN_API_KEY: 'sk-q', GEMINI_API_KEY: 'g' }), fetchImpl });
    expect([provider, model]).toEqual(['gemini', GEMINI_FALLBACK_MODEL]);
    expect(fetchImpl.mock.calls[1][0]).toContain(`${GEMINI_FALLBACK_MODEL}:generateContent`);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toEqual(geminiBody);
    expect((await res.json()).candidates[0].content.parts[0].text).toBe('from gemini');
  });

  it("reports Qwen's own error when there is no Gemini to fall back to", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(qwenReply('', 429));
    const { res } = await generateContent(geminiBody, { env: envOf({ QWEN_API_KEY: 'sk-q' }), fetchImpl });
    expect(res.status).toBe(429);
    expect((await res.json()).error.message).toBe('throttled');
  });

  it('treats a network failure like any other Qwen failure', async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new Error('reset')).mockResolvedValueOnce(geminiReply('ok'));
    const { provider } = await generateContent(geminiBody, { env: envOf({ QWEN_API_KEY: 'sk-q', GEMINI_API_KEY: 'g' }), fetchImpl });
    expect(provider).toBe('gemini');
  });

  it('goes straight to Gemini when no Qwen key is set, and says so when neither is', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(geminiReply('ok'));
    expect((await generateContent(geminiBody, { env: envOf({ GEMINI_API_KEY: 'g' }), fetchImpl })).provider).toBe('gemini');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const none = await generateContent(geminiBody, { env: envOf({}), fetchImpl });
    expect(none.res.status).toBe(503);
  });
});

describe('model selection and helpers', () => {
  it('prefers a feature override, then QWEN_MODEL, then qwen-flash', () => {
    expect(qwenModel(envOf({}), 'X')).toBe('qwen-flash');
    expect(qwenModel(envOf({ QWEN_MODEL: 'qwen-plus' }), 'X')).toBe('qwen-plus');
    expect(qwenModel(envOf({ QWEN_MODEL: 'qwen-plus', X: 'qwen-max' }), 'X')).toBe('qwen-max');
  });

  it('names the answering model for cache keys, so switching provider never serves an old answer', () => {
    expect(textModelName(envOf({ QWEN_API_KEY: 'k' }))).toBe('qwen-flash');
    expect(textModelName(envOf({}))).toBe(GEMINI_FALLBACK_MODEL);
  });

  it('unwraps an array that JSON mode put inside an object', () => {
    expect(firstArray([1])).toEqual([1]);
    expect(firstArray({ entities: [{ a: 1 }] })).toEqual([{ a: 1 }]);
    expect(firstArray({ n: 1 })).toBeNull();
  });
});

describe('Qwen images', () => {
  it('asks the native multimodal endpoint for one square qwen-image-2.0 image without a watermark', () => {
    const { url, body } = qwenImageRequest('Ruth in the field', 42, envOf({}));
    expect(url).toBe('https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation');
    expect(body.model).toBe('qwen-image-2.0');
    expect(body.input.messages[0].content[0].text).toBe('Ruth in the field');
    expect(body.parameters).toMatchObject({ size: '1024*1024', n: 1, watermark: false, prompt_extend: false, seed: 42 });
  });

  it('honours QWEN_IMAGE_MODEL and keeps seeds inside DashScope\'s range', () => {
    const { body } = qwenImageRequest('x', 2 ** 40 + 5, envOf({ QWEN_IMAGE_MODEL: 'z-image-turbo' }));
    expect(body.model).toBe('z-image-turbo');
    expect(body.parameters.seed).toBeLessThan(2147483647);
    expect(qwenImageRequest('x', undefined, envOf({})).body.parameters.seed).toBeUndefined();
  });

  it('finds the image URL in a reply and refuses anything else', () => {
    const reply = { output: { choices: [{ message: { content: [{ image: 'https://oss.example/a.png?sig=1' }] } }] } };
    expect(qwenImageUrl(reply)).toBe('https://oss.example/a.png?sig=1');
    expect(qwenImageUrl({ code: 'InvalidParameter' })).toBeNull();
    expect(qwenImageUrl({ output: { choices: [{ message: { content: [{ image: 'http://plain' }] } }] } })).toBeNull();
  });
});
