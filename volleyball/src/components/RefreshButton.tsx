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
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 12a9 9 0 0 0-15.36-6.36L3 8" />
          <path d="M3 3v5h5" />
          <path d="M3 12a9 9 0 0 0 15.36 6.36L21 16" />
          <path d="M21 21v-5h-5" />
        </svg>
      </span>
      <span>{refreshing ? '刷新中…' : '刷新'}</span>
    </button>
  );
}
