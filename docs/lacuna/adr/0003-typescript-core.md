# ADR-0003：核心命令行工具用 TypeScript（Node.js）实现

- 状态：已接受
- 日期：2026-11-07

## Problem
`core/` 里的 `lacuna` 命令行工具要选一种实现语言。
它要能被三家 agent 通过 shell 调用，以后还要承载 MCP server（`mcp/`），
可能还要写 pi 的原生 extension。

## Decision
用 TypeScript，运行在 Node.js 上，要求 Node.js ≥ 24（目前仍受支持的 LTS 版本线）。
`core/`、`mcp/` 和 pi extension 都用这一种语言。通过 npm 分发。

## Alternatives considered
- **Python**
  优点：图和知识处理相关的库最多（例如 networkx 做图算法、rdflib 做语义网），写原型最快；
  PyPI 上的 `lacuna-cli` 包名还空着。
  不用的原因：和 pi extension 不是同一种语言，以后做 pi 的原生增强就得维护两种语言；
  Python 的环境管理（venv、pipx、PEP 668）让用户安装多一步；作者更习惯 TypeScript。
- **Go**
  优点：编译成单个二进制文件，不需要运行时，启动快，分发最省心。
  不用的原因：同样和 pi extension 语言不一致；
  要为 macOS、Linux、Windows 和 arm64、x64 各编一份，发布流程更重。
- **Rust**
  优点：单个二进制、性能最好；Codex CLI 本身就是用 Rust 写的。
  不用的原因：这个工具主要在读写文件、处理文本，性能不是瓶颈；
  Rust 的开发成本换不来对应的收益。

## Consequences
- 收益：一种语言覆盖命令行工具、MCP server 和 pi extension；
  能直接用 npm 和 `npx` 分发；用类型约束节点和边的数据结构。
- 代价：用户需要先装 Node.js；Node 程序的冷启动比原生二进制慢（几十到几百毫秒），
  对 agent 偶尔调用一次来说可以接受；如果用到原生扩展模块，会有预编译二进制的兼容问题。
- 限制：Node.js ≥ 24。具体最低版本可能随 ADR-0004 选的依赖再收紧。
