# ADR-0009：Pi Desktop 在运行时加载本机安装的 lacuna

- 状态：被 ADR-0011 取代
- 日期：2026-11-08

## Problem
ADR-0007 定了 Pi Desktop 以库的方式使用 lacuna core，但没有定 Pi Desktop 怎么拿到这个库。
Pi Desktop 是单独的仓库，发布成 Electron 安装包；lacuna 还没有发布到 npm。
agent 用的是本机 PATH 里的 `lacuna` 命令（`npm link` 装的），界面用的库最好和它是同一份，
否则 agent 写入的格式和界面读取的规则可能对不上。

## Decision
1. **Pi Desktop 不把 lacuna 打包进安装包**，而是像对待 pi 一样，在运行时找到本机安装的 lacuna：
   在 PATH 里找到 `lacuna` 命令，解析符号链接得到 `.../core/dist/cli.js`，
   再在 Pi Desktop 的主进程里加载同一目录下的 `index.js`。
2. **找不到 lacuna，或者库里缺少需要的函数时**，Pi Desktop 关闭术语功能，其他功能照常；在设置里说明原因。
3. **Pi Desktop 用到的库函数，就是 lacuna 对外承诺的接口**：
   `resolveStore`、`readStore`、`termIndexOf`、`annotateMarkdown`、`nodeView`，以及类型 `NodeInfo`、`TermMatch`、`NodeView`。
   改动要保持向后兼容；不兼容的改动要先写 ADR。
4. **认词在主进程里完成**，渲染进程通过 IPC 请求结果。渲染进程开着沙箱，不能读文件，也不能加载本机的模块。

## Alternatives considered
- **把 lacuna core 发布到 npm，Pi Desktop 作为依赖打包进安装包**
  优点：版本固定，构建时就能做类型检查；用户不用另外安装 lacuna 也能看到界面。
  不用的原因：要先定 npm 包名和发布流程（ADR-0001 说过要用带作用域的包名）；
  打包进去的版本和 agent 用的命令行版本会各自升级，界面和 agent 可能按两套规则读写同一个知识库。
- **用本地路径依赖（`file:../../lacuna/core`）**
  优点：开发时最简单，构建时就能做类型检查。
  不用的原因：依赖两个仓库在磁盘上的相对位置，换一台机器或者在 CI 上就会坏。
- **在渲染进程里认词**
  优点：不需要 IPC，悬停时没有任何等待。
  不用的原因：渲染进程开着沙箱，加载不了本机的模块；只能把认词逻辑复制一份进 Pi Desktop，
  违背 ADR-0007“规则只在 core 里实现一次”。

## Consequences
- 收益：Pi Desktop 和 agent 用的是同一份 lacuna，规则不会对不上；不需要先发布 npm 包；没装 lacuna 的用户完全不受影响。
- 代价：
  - lacuna 的库函数成了对外承诺的接口，以后改动要顾及 Pi Desktop；
  - Pi Desktop 在构建时检查不了 lacuna 的类型，只能在自己的仓库里写一份接口声明，加载时再检查函数是否存在；
  - 每次认词多一次 IPC 往返，在毫秒级。
- 限制：Windows 上 `lacuna` 是一个 `.cmd` 启动脚本，要像 Pi Desktop 找 pi 那样换算到 `dist/cli.js`；目前只在 macOS 上验证过。
