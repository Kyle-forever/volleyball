import { Component, type ReactNode } from 'react';

export class DetailBoundary extends Component<{ children: ReactNode; court?: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert" className="game-detail">
        <p>{this.props.court ? '站位模拟暂时不可用，仍可查看球局和报名名单。' : '球局详情暂时无法显示，请重试。'}</p>
        <div>
          <button type="button" className="btn" onClick={() => this.setState({ failed: false })}>
            重试
          </button>
          {!this.props.court && (
            <>
              {' '}
              <a className="game-detail-back" href="#games">
                返回球局列表
              </a>
            </>
          )}
        </div>
      </section>
    );
  }
}
