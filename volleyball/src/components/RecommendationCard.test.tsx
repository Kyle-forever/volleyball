import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecommendationCard } from './RecommendationCard';

describe('首页球局推荐卡片', () => {
  it('展示推荐标题、原因、球局信息与两个操作', () => {
    const html = renderToString(
      <RecommendationCard
        recommendation={{
          gameId: 'g1',
          gameTitle: '缺个二传，来不？',
          sport: 'volleyball',
          sportLabel: '排球',
          startsAt: '2026-12-22T19:30',
          venue: '西侧球场',
          headline: '今天有一场适合你的排球局。',
          reason: '你擅长二传，该球局刚好缺少二传，且时间与你的空闲安排匹配。',
          reasons: ['位置契合：二传', '空闲时间匹配'],
          score: 80,
          position: 'setter',
          timeMatch: 'declared',
          coPlayers: [],
        }}
        onOpen={() => undefined}
        onDismiss={() => undefined}
      />,
    );
    expect(html).toContain('今天有一场适合你的排球局。');
    expect(html).toContain('你擅长二传，该球局刚好缺少二传，且时间与你的空闲安排匹配。');
    expect(html).toContain('缺个二传，来不？');
    expect(html).toContain('西侧球场');
    expect(html).toContain('查看球局');
    expect(html).toContain('暂不感兴趣');
  });
});
