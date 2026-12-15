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
  if (!response.ok) throw new Error('AI 暂时没能生成说明。');
  const result: { explanation?: unknown } = await response.json();
  if (typeof result.explanation !== 'string' || !result.explanation.trim()) {
    throw new Error('AI 暂时没能生成说明。');
  }
  return result.explanation.trim().slice(0, 320);
}
