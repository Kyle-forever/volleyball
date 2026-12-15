// Supabase Edge Function：把一句约球需求解析成结构化草稿。
//
// 部署：
//   supabase functions deploy parse-intent
// 配置（密钥只存在服务端，绝不下发到浏览器）：
//   supabase secrets set LLM_BASE_URL=https://api.deepseek.com/v1
//   supabase secrets set LLM_API_KEY=sk-xxx
//   supabase secrets set LLM_MODEL=deepseek-flash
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
- maxCourts: 1-6 的整数，表示最多同时开几块场地；用户没提场地数量时不要编造
- skillMix: { newbie, casual, advanced } 三个非负整数，和约等于 targetPlayers
- understood: 3-6 条“我理解到的需求”，每条不超过 20 字，用用户能看懂的话
- uncertainty: 0-3 条需要用户确认的点
- confidence: 0-1 的小数

规则：
1. 用户没说的人数、时间不要编造，写进 uncertainty。
2. “两场/两块场地”对应 courtIds 取前两个；“三块”取三个；用户说“开四块/五块/六块场地”时把 maxCourts 设为对应数字（courtIds 只取前三个已命名球场）。
3. 新手多 → newbie 占比约 60%；熟手多 → advanced 占比约 45%。
4. 不确定就降低 confidence，不要猜。`;

const FEASIBILITY_PROMPT = `你是校园野球局的组局参谋。收到的 JSON 是程序计算的汇总数据。只输出 JSON，格式为 {"explanation":"一到两句简短中文"}。说明最影响成局的因素，并给出一条可操作的建议。按实际报名、位置缺口和天气数据分析。percent 是固定的规则估计，不改写数字，也不当作统计概率。预报缺失时提醒确认；室内场地忽略室外天气。只参考收到的数据，不猜测，不编造新数字。`;

interface RequestBody {
  task?: unknown;
  metrics?: unknown;
  text?: unknown;
  now?: unknown;
}

function feasibilityMetrics(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const data = input as Record<string, unknown>;
  const number = (value: unknown, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(0, Math.min(max, value))) : null;
  const sport = ['volleyball', 'football', 'basketball', 'tableTennis', 'tennis', 'badminton'].find(
    (item) => item === data.sport,
  );
  const target = number(data.target, 36);
  const registered = number(data.registered, 36);
  const percent = number(data.percent, 100);
  if (!sport || !target || registered === null || percent === null) return '';

  const positions =
    data.positions && typeof data.positions === 'object' ? (data.positions as Record<string, unknown>) : null;
  const allowedPositions = ['一传', '主攻', '副攻', '二传', '自由人', '接应'];
  const gaps = Array.isArray(positions?.gaps)
    ? positions.gaps.slice(0, allowedPositions.length).flatMap((gap: unknown) => {
        if (!gap || typeof gap !== 'object') return [];
        const item = gap as Record<string, unknown>;
        const position = allowedPositions.find((label) => label === item.position);
        const count = number(item.count, 4);
        return position && count ? [{ position, count }] : [];
      })
    : [];
  const weather = data.weather && typeof data.weather === 'object' ? (data.weather as Record<string, unknown>) : {};
  const status =
    ['good', 'caution', 'reschedule', '室内', '无预报'].find((item) => item === weather.status) ?? '无预报';

  return JSON.stringify({
    sport,
    target,
    registered,
    missing: Math.max(0, target - registered),
    percent,
    positions: sport === 'volleyball' ? gaps : null,
    weather: {
      status,
      wind: number(weather.wind, 250),
      gust: number(weather.gust, 250),
      rain: number(weather.rain, 100),
    },
  });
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

  // 两种任务均只允许当前项目的已登录用户调用。
  const authorization = request.headers.get('authorization');
  const projectUrl = Deno.env.get('SUPABASE_URL');
  const projectKey = Deno.env.get('SUPABASE_ANON_KEY') || request.headers.get('apikey');
  if (!projectUrl || !projectKey) return json({ error: '项目配置缺失' }, 503);
  if (!authorization?.startsWith('Bearer ')) return json({ error: '请先登录' }, 401);
  try {
    const user = await fetch(projectUrl + '/auth/v1/user', {
      headers: { authorization, apikey: projectKey },
      signal: AbortSignal.timeout(4000),
    });
    if (!user.ok || !(await user.json())?.id) return json({ error: '请重新登录' }, 401);
  } catch {
    return json({ error: '登录验证暂不可用' }, 503);
  }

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
  const feasibility = body.task === 'feasibility';
  const metrics = feasibility ? feasibilityMetrics(body.metrics) : '';
  if (feasibility && !metrics) return json({ error: '无效的组局指标' }, 400);
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 500) : '';
  if (!feasibility && text.length < 2) return json({ error: '描述太短' }, 400);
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
        ...(feasibility ? { max_tokens: 512 } : {}),
        ...(feasibility && new URL(baseUrl).hostname === 'api.deepseek.com' ? { thinking: { type: 'disabled' } } : {}),
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: feasibility ? FEASIBILITY_PROMPT : SYSTEM_PROMPT },
          { role: 'user', content: feasibility ? metrics : `当前时间：${now}\n用户说：${text}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error('LLM HTTP', response.status);
      return json({ error: '模型调用失败', status: response.status }, 502);
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return json({ error: '模型没有返回内容' }, 502);
    const parsed = extractJson(content);
    if (feasibility) {
      const explanation = (parsed as { explanation?: unknown } | null)?.explanation;
      if (typeof explanation !== 'string' || !explanation.trim()) return json({ error: '缺少分析结果' }, 502);
      return json({ explanation: explanation.trim().slice(0, 320) });
    }
    return json(parsed);
  } catch (cause) {
    return json({ error: cause instanceof Error ? cause.message : '解析失败' }, 502);
  } finally {
    clearTimeout(timer);
  }
});
