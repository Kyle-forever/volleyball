import type { FeasibilityEstimate } from '../domain/feasibility';
import { INTENT_ENDPOINT, SUPABASE_KEY } from './config';
import { supabase } from './games';

export async function explainFeasibility(estimate: FeasibilityEstimate): Promise<string> {
  if (!supabase || !INTENT_ENDPOINT) throw new Error('AI 分析暂不可用。');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('登录后可以生成 AI 说明。');

  const response = await fetch(INTENT_ENDPOINT, {
    method: 'POST',
    signal: AbortSignal.timeout(16000),
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + token,
    },
    body: JSON.stringify({ task: 'feasibility', metrics: estimate }),
  });
  if (response.status === 404) throw new Error('未找到 AI 服务，请管理员部署 parse-intent 函数。');
  if (response.status === 401) throw new Error('登录验证失败，请重新登录。');
  if (response.status === 503) throw new Error('AI 服务配置尚未完成，请联系管理员检查模型配置。');
  if (response.status === 502) throw new Error('模型调用失败，请稍后重试或联系管理员检查函数日志。');
  if (!response.ok) throw new Error('AI 暂时没能生成说明。');
  const result: { explanation?: unknown } = await response.json();
  if (typeof result.explanation !== 'string' || !result.explanation.trim()) {
    throw new Error('AI 暂时没能生成说明。');
  }
  return result.explanation.trim().slice(0, 320);
}
