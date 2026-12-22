type RefreshHandler = () => void | Promise<void>;

const handlers = new Set<RefreshHandler>();

/** 注册页面级刷新处理器；App 的全局刷新按钮会依次通知所有已注册页面。 */
export function subscribeRefresh(handler: RefreshHandler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

/** 触发所有已挂载页面/弹窗重新拉取自己的最新数据。 */
export async function runRefreshHandlers(): Promise<void> {
  await Promise.allSettled(Array.from(handlers).map((handler) => handler()));
}
