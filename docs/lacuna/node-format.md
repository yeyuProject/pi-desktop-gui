# 节点文件格式

本文描述知识库的目录结构和节点文件的格式，依据是 [ADR-0004](adr/0004-graph-storage.md)，
以及后来补充和修改它的 [ADR-0005](adr/0005-term-citation.md)、[ADR-0006](adr/0006-question-driven-learning.md)、[ADR-0007](adr/0007-term-recognition.md)、[ADR-0008](adr/0008-record-only-hard-terms.md)、[ADR-0010](adr/0010-single-knowledge-base.md)。
人、agent 和 `lacuna` 命令行工具都按这份格式读写节点。

## 知识库目录

```
~/.lacuna/
├── nodes/          # 每个节点一个 Markdown 文件，文件名是 <id>.md
├── config.yaml     # 可选的配置，见“配置”一节
├── routes/         # 选题路线，每个选题最多一份 YAML
├── trash/          # lacuna_remove 删掉的节点，不算节点，也不进 git
├── .gitignore      # 忽略 index.db，由 lacuna 自动生成
└── index.db        # SQLite 派生索引，可以随时删掉重建（尚未实现）
```

**知识库只有一个**（ADR-0010）：`~/.lacuna/`，可以用环境变量 `LACUNA_HOME` 改位置，第一次写入时自动创建。
不管在哪个目录、哪个会话、哪个 agent 里用，读写的都是这一份。问过的词连成一张图：
扫盲时问到的词作为前置挂在问到它的地方，一个词可以被多个目标用到，只出现一次。

项目目录里的 `.lacuna/` 不再被读取；以前的 `lacuna init` 和 `--personal` 已经去掉。

`nodes/` 里的 Markdown 文件是唯一的真实来源，`index.db` 只是从它们派生出来的索引。

## 节点文件

一个节点是 `nodes/<id>.md`，开头是 YAML frontmatter，后面是 Markdown 正文：

```markdown
---
id: vae
title: 变分自编码器
aliases:
  - VAE
  - Variational Autoencoder
type: concept
created: 2026-11-08
depends_on:
  - latent-variable
---

# 变分自编码器

把数据压成隐变量的分布，再从隐变量还原出数据。

训练时用[[variational-inference|变分推断]]求近似……

出处：在 sovits-decoder 的解释里问到。
```

**正文的约定**（ADR-0006）：`# 标题` 下面的第一段是简短解释，用于悬停预览和 `lacuna_show` 的摘要；
后面可以写详细解释、例子和出处。

### frontmatter 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 节点 id，必须和文件名（去掉 `.md`）一致。规则见下文。 |
| `title` | 是 | 节点标题，可以包含任何字符。 |
| `aliases` | 否 | 其他叫法，比如英文全称、缩写，是一个字符串列表（[ADR-0005](adr/0005-term-citation.md)）。字段名和 Obsidian 的 aliases 属性相同。 |
| `type` | 是 | `concept`（知识点）、`topic`（选题，一个研究问题或想改进的目标）或 `adr`（决策记录）。 |
| `status` | 否 | `unknown`（不会）、`learning`（在学）或 `known`（已懂）。学习流程不设置也不读取它（ADR-0006），`lacuna_add` 不指定就不写。 |
| `created` | 是 | 创建日期，格式 `YYYY-MM-DD`，用本地时间。 |
| `depends_on` | 是 | 这个节点依赖的节点 id 列表，可以为空 `[]`。 |

`lacuna` 用 YAML 1.2 解析 frontmatter，所以 `created` 读出来是字符串。
YAML 1.1 解析器（例如 PyYAML）会把不带引号的 `2026-11-07` 读成日期类型，用这类工具处理时要注意。

纯数字或 `true` 这类会被 YAML 当成别的类型的 id 和标题，写入时会加上引号，例如 `id: "123"`。

## id 规则

id 会成为文件名，也是 `[[...]]` 引用里写的内容，所以要求规范、唯一：

- 只包含文字和数字，英文字母必须小写；
- 用单个连字符 `-` 分隔，开头和结尾不能是连字符；
- UTF-8 编码后不超过 200 字节；
- 同一个知识库里不能重复。

不指定 id 时，`lacuna_add` 按下面的步骤由标题生成：

1. 用 Unicode NFKC 规范化，把全角字母和数字转成半角；
2. 转成小写；
3. 把连续的非文字、非数字字符替换成一个 `-`；
4. 去掉开头和结尾的 `-`。

例如 `TCP 三次握手` → `tcp-三次握手`，`ＴＣＰ／ＩＰ` → `tcp-ip`。

手动指定的 id（`--id`、`--depends-on`）也必须符合这个规则，否则会报错并给出建议写法。

## 边

节点之间的边有两个来源：

1. **frontmatter 里的带类型关系**。目前只有 `depends_on`：A 的 `depends_on` 里有 B，表示要弄懂 A 得先弄懂 B。
   节点不能依赖自己。学习时，在 A 的解释里问到了 B，就记一条 A 依赖 B（ADR-0006）：
   B 还不存在时用 `lacuna_add({title:"B","needed-by":["A"]})`，已经存在时用 `lacuna_link({id:"A",depends_on:["B"]})`。
2. **正文里的引用**。像论文一样引用别的节点，写法和 Obsidian 的双链一样（[ADR-0005](adr/0005-term-citation.md)）：
   - `[[id]]`：直接写节点 id；
   - `[[id|原文]]`：`|` 前面是节点 id，后面是正文里显示的文字，比如 `[[layernorm|LayerNorm]]`。

   因为文件名就是 id，Obsidian 可以直接打开 `nodes/` 并显示图谱。
   - `[[` 和 `|`（或 `]]`）之间只能写节点 id，不能写标题或别名，前后也不能有空格。
   - 不支持 `[[id#标题]]` 写法。
   - 围栏代码块和行内代码里的 `[[...]]` 不算引用，比如 shell 的 `[[ -f x ]]`。
   - 节点以外的 Markdown 文件（笔记、讲解）也可以这样引用节点，用 内置 `checkFiles` 检查。

依赖或引用的节点可以暂时不存在，表示“知道自己还缺这个知识点，但还没记下来”。
`lacuna_add` 和内置 `checkStore` 遇到这种情况会给出提醒，但不会报错。

## 叫法

节点的 id、title 和 aliases 都算它的“叫法”。`lacuna_find({term:"<术语>"})` 按叫法查节点。

比较两个叫法时，先做 Unicode NFKC 规范化、转小写、把连续空白合成一个空格。
不去掉标点，所以 `C`、`C++`、`C#` 是三个不同的叫法。

一个叫法可以对应多个节点（不同领域的术语可能重名），这时 `lacuna_find` 会全部列出来，`checkStore` 会给出提醒。

### 认词

内置的 `annotateMarkdown` 在一段文字里认出问过的词（ADR-0007）：

- 只用 title 和 aliases，不用 id；比较方式和上面一样；
- 不认 `topic` 类型的节点，选题不是术语（ADR-0008）；
- 从左往右，每个位置取能匹配上的最长叫法，比如有“变分自编码器”就不再单独认其中的“编码器”；
- 以英文字母或数字开头、结尾的叫法，前后不能紧挨着字母或数字，所以 “kiln” 里不会认出 “ln”；中文叫法没有这个限制；
- 跳过代码块和行内代码；写成 `[[id|原文]]` 的地方直接用它指定的节点；
- 一个词不会跨行认出来。

## 写入规则

- `lacuna_add` 不会覆盖已有节点。id 冲突时报错，换一个标题或者用 `id` 指定别的 id。
- `lacuna_link` 和 `lacuna_add` 的 `needed-by` 修改已有节点的 `depends_on` 时，保留其他字段、注释和正文。
- `lacuna_remove` 把节点文件移到 `trash/`，并从其他节点的 `depends_on` 里去掉它；
  正文里的 `[[...]]` 引用不自动修改，只给出提醒。
- 界面只读节点，通过主进程可以标记和删除路线分支（ADR-0012）。
- 用户可以直接编辑节点文件，请保持文件名和 `id` 一致。学习技能用内置工具写入，先检查依赖、重名和正文引用。

## 校验

内置 `checkStore` 检查知识库里的所有节点文件，只读，不改任何文件。
它会跳过 `nodes/` 里的隐藏文件、目录和不是 `.md` 的文件。

内置 `checkFiles` 只检查这些文件里的 `[[...]]` 引用，对照当前知识库的节点，不要求这些文件有 frontmatter。

报告的问题分两种：

- **错误**：格式不对，必须修。有错误时退出码为 1。
  - 文件开头没有 frontmatter，或者 frontmatter 不是合法的 YAML；
  - 缺少必填字段，或者字段的值不符合上面的表格；
  - 文件名不是合法的 id，或者 `id` 和文件名不一致；
  - `aliases` 不是字符串列表；
  - `depends_on` 里有不合法的 id，或者依赖了自己；
  - `[[...]]` 里写的不是合法的 id，或者用了 `[[id#标题]]`、`[[id|]]`。
    写的是某个节点的叫法（标题、别名）时，会建议改成 `[[那个节点的 id|原文]]`。
- **提醒**：格式没问题，但还没收尾。只有提醒时退出码为 0。
  - 依赖或引用的节点还不存在；
  - `depends_on` 或 `aliases` 里有重复的项；
  - 一个叫法对应多个节点。

frontmatter 里有表格以外的字段（比如 `tags`）不算问题，lacuna 会忽略它们。
`aliases:` 后面什么都不写（Obsidian 清空属性时会这样）也不算问题，当作没有别名。

## 配置

配置放在知识库里的 `config.yaml`，也就是 `~/.lacuna/config.yaml`（`LACUNA_HOME` 改了位置时跟着变），
它覆盖默认值。`lacuna_config` 显示生效的配置。

```yaml
dive:
  mode: ask      # ask（默认）：一边拆一边问；outline：先拆好整棵树，再让用户确认
```

不认识的配置项会给出提醒并忽略；值不合法时报错。

## 路线文件

`routes/<选题 id>.yaml` 和 `nodes/` 共用 `LACUNA_HOME`。分支不参与认词、关系图和大纲。

```yaml
version: 1
topic: faster-page
lastId: 2
current: b2
branches:
  - id: b1
    title: 首屏加载
    note: 从打开页面到看到内容
    state: explained
    summary: 先减少首屏请求。
    terms: [cdn]
    children: []
  - id: b2
    title: 资源体积
    note: 需要传输多少数据
    state: open
    children: []
```

- `lastId` 记已分配的最大编号，删除分支不减。未记录时从已有编号取最大值。`current` 在还没选或所在子树已删除时省略。
- `state` 可为 `open`（没走）、`known`（用户说已了解）、`explained`（讲过）。一次新增 2–6 个分支，最多 6 层、120 个分支。标题 80 字，说明 200 字，小结 2000 字。
- `terms` 和 `summary` 可省略。删除子树时词移到父分支。删除第一层分支时，词仍由选题节点的 `depends_on` 保留，在关系图中可见。以后在新分支遇到同一个词，可以用 `lacuna_link` 再挂到该分支。选题总结只追加在节点正文的“往上推”段落。
- 路线损坏时，`lacuna_add` 和 `lacuna_link` 仍会保存词和选题关联，并提醒哪个文件需要修复。修好后选中分支，用 `lacuna_link` 补上分支关联。
- 删除选题或明确执行 `start` 并指定 `reset: true` 时，旧路线移入 `trash/routes/`。文件损坏时先按报错路径检查原文，没有明确重置就不覆盖。
