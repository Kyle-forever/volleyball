interface RefreshButtonProps {
  onRefresh: () => void | Promise<void>;
  refreshing: boolean;
}

/** 固定悬浮的刷新按钮：主页面、详情页、聊天和弹窗上都可直接重新拉取最新数据。 */
export function RefreshButton({ onRefresh, refreshing }: RefreshButtonProps) {
  return (
    <button
      type="button"
      className="refresh-fab"
      onClick={() => void onRefresh()}
      disabled={refreshing}
      aria-label="刷新当前页面最新数据"
      title="刷新球局、天气和当前页面数据"
    >
      <span className={`refresh-fab__icon${refreshing ? ' is-spinning' : ''}`} aria-hidden="true">
        ↻
      </span>
      <span>{refreshing ? '刷新中…' : '刷新'}</span>
    </button>
  );
}
