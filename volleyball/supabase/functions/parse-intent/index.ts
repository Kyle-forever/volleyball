// Supabase Edge Function：把一句约球需求解析成结构化草稿。
//
// 部署：
//   supabase functions deploy parse-intent
// 配置（密钥只存在服务端，绝不下发到浏览器）：
//   supabase secrets set LLM_BASE_URL=https://api.deepseek.com/v1
//   supabase secrets set LLM_API_KEY=sk-xxx
//   supabase secrets set LLM_MODEL=deepseek-chat
// 前端：
//   VITE_INTENT_ENDPOINT=https://<project>.supabase.co/functions/v1/parse-intent

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SYSTEM_PROMPT = `你是校园野球局（排球、足球、篮球、乒乓球、网球、羽毛球）的组局助手。把用户的一句话解析成 JSON，只输出 JSON，不要解释。
字段：
- title: 2-20 字的球局标题
- startsAt: 本地时间 "YYYY-MM-DDTHH:mm"，必须晚于当前时间
- durationMin: 60-180 的整数
- targetPlayers: 2-36 的整数
- courtIds: 数组，只能取 "west" | "middle" | "east"
- skillMix: { newbie, casual, advanced } 三个非负整数，和约等于 targetPlayers
- understood: 3-6 条“我理解到的需求”，每条不超过 20 字，用用户能看懂的话
- uncertainty: 0-3 条需要用户确认的点
- confidence: 0-1 的小数

规则：
1. 用户没说的人数、时间不要编造，写进 uncertainty。
2. “两场/两块场地”对应 courtIds 取前两个；“三块”取三个。
3. 新手多 → newbie 占比约 60%；熟手多 → advanced 占比约 45%。
4. 不确定就降低 confidence，不要猜。`;

interface RequestBody {
  text?: unknown;
  now?: unknown;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function extractJson(content: string): unknown {
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('模型没有返回合法 JSON');
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const baseUrl = Deno.env.get('LLM_BASE_URL');
  const apiKey = Deno.env.get('LLM_API_KEY');
  const model = Deno.env.get('LLM_MODEL');
  if (!baseUrl || !apiKey || !model) {
    return json({ error: 'LLM 未配置' }, 503);
  }

  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return json({ error: '请求体不是 JSON' }, 400);
  }
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 500) : '';
  if (text.length < 2) return json({ error: '描述太短' }, 400);
  const now = typeof body.now === 'string' ? body.now : new Date().toISOString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `当前时间：${now}\n用户说：${text}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text();
      return json(
        {
          error: `模型调用失败：${response.status}`,
          detail: detail.slice(0, 200),
        },
        502,
      );
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return json({ error: '模型没有返回内容' }, 502);
    return json(extractJson(content));
  } catch (cause) {
    return json({ error: cause instanceof Error ? cause.message : '解析失败' }, 502);
  } finally {
    clearTimeout(timer);
  }
});
