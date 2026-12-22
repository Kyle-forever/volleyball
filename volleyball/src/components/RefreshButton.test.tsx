import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { runRefreshHandlers, subscribeRefresh } from '../data/refreshBus';
import { RefreshButton } from './RefreshButton';

describe('页面刷新', () => {
  it('按钮展示刷新文案和正在刷新状态', () => {
    const idle = renderToString(<RefreshButton onRefresh={() => undefined} refreshing={false} />);
    expect(idle).toContain('refresh-fab');
    expect(idle).toContain('refresh-fab__icon');
    expect(idle).toContain('<svg');
    expect(idle).not.toContain('↻');
    expect(idle).toContain('刷新');
    expect(idle).toContain('aria-label="刷新当前页面最新数据"');

    const busy = renderToString(<RefreshButton onRefresh={() => undefined} refreshing />);
    expect(busy).toContain('刷新中…');
    expect(busy).toContain('disabled');
  });

  it('全局刷新会等待已挂载页面各自重新加载，并清理已卸载页面的处理器', async () => {
    let calls = 0;
    const unsubscribe = subscribeRefresh(async () => {
      await Promise.resolve();
      calls += 1;
    });
    let staleCalls = 0;
    const unsubscribeStale = subscribeRefresh(() => {
      staleCalls += 1;
    });
    unsubscribeStale();

    await runRefreshHandlers();
    unsubscribe();
    await runRefreshHandlers();

    expect(calls).toBe(1);
    expect(staleCalls).toBe(0);
  });
});
