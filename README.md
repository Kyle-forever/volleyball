# 野球局

面向校园室外排球的 AI 组局助手：一句话说清想怎么打，系统结合风况、人数、场地与位置偏好，生成可检查、可修改、可执行的组局方案。

- 源码、架构与测试文档：[`volleyball/`](./volleyball/README.md)
- 在线演示：https://kyle-forever.github.io/volleyball/

> 说明：根目录当前放的是构建产物（`index.html`、`assets/`、`favicon.svg`），供 GitHub Pages 的「分支部署」直接发布。
> 仓库里已经准备好了 `.github/workflows/deploy.yml`；等管理员把 Pages 的 Source 改为 **GitHub Actions** 后，
> 可以删除根目录这些产物、把 `volleyball/` 的内容移到根目录，改由该工作流自动构建发布。
