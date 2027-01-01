# dsh-model-discovery-metadata

[English](README.md) | 简体中文

一个零运行时依赖的 DeepSeek Harness (DSH) 插件：让 **设置 > 模型 > 获取可用模型** 从提供商实时的 `GET /models` 响应中读取每个模型的**上下文窗口**、**最大输出 token 数**、**接受的输入类型**和**推理等级**，并在采用模型时填入模型行。

## 功能概述

原版 DSH 的模型发现（`llm-pi-ai`）要么直接返回离线目录，要么只列出模型 id、名称和少量容量字段，忽略列表响应里的输入模态与推理等级字段，也不会为已知目录路由查询实时的 `/models` 端点。

本插件完整保留原版模型选择窗口、状态存储、子插槽、语言切换和设置 schema 校验，只增强发现与采用环节：

1. **实时列表与元数据解析。** 用户点击获取模型时请求本插件注册的 Host 接口。Host 优先使用表单草稿里的 `baseURL`、`api`、`apiKey`，缺省时使用已保存的 profile 配置、请求头与凭据，向提供商发送 `GET /models`（或对应协议的模型列表路径）。即使是已知目录路由，也优先查询实时列表。
2. **逐字段目录回退，失败再回退标准发现。** 列表未披露的字段按模型 id 从 pi-ai 离线目录补齐（`reasoningEfforts` 除外——绝不从目录编造推理配置）。若实时列表获取失败，调用原版 `llm.discoverModels` 回退；若两者都失败，返回清理和脱敏后的错误信息，由界面原有错误提示展示。
3. **采用到编辑行且不覆盖手动修改、不让容量显示错位。** 点击**更新列表**后，把全部四项已披露字段（`contextWindow`、`maxTokens`、`input` 输入类型以及已披露的 `reasoningEfforts`）写入**新加入**的模型行；对**已存在且保留勾选**的模型行只更新 `input` 与 `reasoningEfforts`，保留行原有的 `contextWindow`、`maxTokens` 和 `name` 不变（与原版保留行容量规则一致，避免原版容量输入框 `editing` 文本缓存与草稿值不一致——预先输入的 `999` 在屏幕上和保存后都是 `999`）。更新列表之后的手动修改在点击**保存**时原样保留。在自定义模型 API 的**创建提供商**表单中，创建时保留行上已有的字段值，仅在行未设置 `reasoningEfforts` 时补入（推理开关先开后关的细微边界见下文 CustomProviderCard 说明）。

## 运行要求

- **DSH 版本：** `^0.4.1-alpha.1`（`engines.dsh`，按 DSH 的 prerelease SemVer 规则匹配；已在 `0.4.1-alpha.1` 上验证）。
- **Profile 服务与界面：** 需要带 `webServer`、`llm` 服务以及 **设置 > 模型** 界面（`@deepseek-ai/dsh-client-ui-settings-models`）的 profile，例如标准 `web` profile。Host 插件动态注入 `webServer` 和 `llm`，并在 `settings`、`credentials` 服务可用时使用它们。Client 包在 `ui-settings` 和 `ui-settings-models` 之后激活。
- **Node.js（仅开发需要）：** `>=22.19.0`（`engines.node`）。安装预构建好的本地目录、npm tarball 或 GitHub 仓库时，**不会**执行 Node 构建或任何安装脚本。

## 安装

包根目录已包含构建产物（Host 用 `index.js`、浏览器用 `client.js`）。**零运行时 npm 依赖**、**无 prepare/install/postinstall 脚本**、**安装时无需构建**。

### 方式 A：DSH 设置界面

1. 打开 **设置 > 插件**（英文：**Settings > Plugins**）。
2. 点击**添加插件**（英文：**Add plugin**），选择**安装第三方插件**（英文：**Install a third-party plugin**）——支持 npm 包名、Git 仓库地址和本地目录路径。
3. 填入以下任一项：
   - 本插件所在的本地目录路径（例如 Windows 上的 `Z:/path/to/dsh-model-discovery-metadata` 或 POSIX 上的 `/path/to/dsh-model-discovery-metadata`）。
   - GitHub 仓库 `github:Sicaduj/dsh-model-discovery-metadata`（或完整 URL `https://github.com/Sicaduj/dsh-model-discovery-metadata`）。本包在仓库中已提交预构建的 `index.js` 与 `client.js`，声明的 `dependencies` 与 `peerDependencies` 都为零，`package.json` 中也没有 `prepare`、`preinstall`、`install`、`postinstall` 脚本，因此无需构建本插件自身的代码。从 Git 源安装仍遵循当前 profile 的 pnpm 构建脚本（`allowBuilds`）策略：若 pnpm 拦截依赖脚本，DSH 插件管理器会报告 `pendingBuilds` 并可提供“允许这些脚本并重试”或 `approvedBuilds` 审批入口。

**私有 GitHub 仓库注意事项：** 若通过 `github:Sicaduj/dsh-model-discovery-metadata` 或私有仓库的 git URL 安装私有仓库，安装机器上必须配置该私有仓库的 Git 读取凭据（可供 `git` 使用的凭据助手、`gh` 登录态可被 `git` 使用，或配对 SSH 密钥的 SSH 形式 git URL）。DSH 插件管理器对 GitHub 规格先做不交互的 `git ls-remote` 探测，实际下载与鉴权交给 pnpm 的 git 获取流程。通过本地目录安装（设置 > 插件，或对本地目录使用 `plugin_manager` `install_bundle`）或安装已下载的发布 tarball `.tgz` 文件（`dsh plugin --profile web add ./dsh-model-discovery-metadata-1.0.0.tgz`——DSH 安装器与官方文档均支持 tarball 规格）都**不需要**该仓库的 Git 凭据。
4. 确认安装。若插件管理器提示 `restart-required` 或重启提示，按界面提示重启 DSH；支持 HMR 的环境下会直接生效。

### 方式 B：DSH 命令行

`dsh plugin` 会把参数转发给 profile 目录下的 pnpm，并自动把声明了 `dsh.bundle` 的包加入 `dsh.profile.bundles`。请不要手工编辑 profile 的 `package.json`。

```sh
# 本地目录（需已包含构建产物，本仓库已包含）：
dsh plugin --profile web add ./dsh-model-discovery-metadata

# GitHub 仓库：
dsh plugin --profile web add github:Sicaduj/dsh-model-discovery-metadata

# 或打包 tarball（npm pack 生成）：
dsh plugin --profile web add ./dsh-model-discovery-metadata-1.0.0.tgz
```

可用 `dsh --profile web --dump-config` 检查合成配置，应能看到 `# == dsh-model-discovery-metadata` 层，并插入 id 为 `model-discovery-metadata`、`name` 为 `dsh-model-discovery-metadata` 的插件行。

## 使用步骤

### 编辑现有提供商（ProviderEditor，目录路由或手声明路由均可）

1. 打开 **设置 > 模型**。
2. 在提供商卡片上点击**编辑**（英文按钮 **Edit**）；如果是新选目录提供商，点击**添加模型提供商**（英文 **Add model provider**）后选择**第三方模型提供商**下的路由。
3. 需要时可先修改草稿中的 **API 地址**（英文 **Base URL**）或 **API key**——本次获取使用草稿值。若 API 地址留空，Host 会依次回退到已保存 profile 的 `baseURL` 或适配器目录项的 `defaultBaseURL`。
4. 点击**获取可用模型**（英文 **Fetch available models**）。插件调用 Host 路由查询实时端点，随后打开原版**选择模型**窗口并列出候选模型（若返回的是合法空列表，则显示原版 `fetchEmpty` 提示）。
5. 勾选需要的模型后点击**更新列表**（英文 **Update list**）：
   - **新加入的模型行**（id 不在更新前草稿 `models` 数组中的行）从本次获取快照获得全部四项已披露字段：`contextWindow`、`maxTokens`、`input`（输入类型）和 `reasoningEfforts`（若有披露）。
   - **已存在且保留勾选的模型行**（更新列表前已存在于草稿中的 id）若 id 在获取快照中，只从列表更新 **`input`（输入类型）和 `reasoningEfforts`（若有披露）**；其 `contextWindow`、`maxTokens` 和 `name` 保持不变，因此屏幕容量输入框显示值与实际保存的模型值始终一致（预先输入的 `999` 保持 `999` 并按 `999` 保存）。
   - 不在获取快照中的行、id 为空的手动行、以及 DeepSeek 结构的行保持原样；未勾选的行按原版选择窗口规则处理。
   - 所有结果只写入编辑草稿，点击**保存**才会落盘。更新列表之后（选择窗口关闭后）的手动改行绝不会在后续保存时被本插件覆盖。
   - 不在获取快照中的行、id 为空的手动行、以及 DeepSeek 结构的行保持原样。
6. 在模型行（折叠时可展开该行）查看字段：上下文窗口与最大输出 token 输入框（新加行按列表填入；已有行保持原值不变）、输入类型复选框（`text` / `image`），以及推理开关（列表披露推理等级时已打开并列出可选等级）。
7. 点击**保存**（英文 **Apply**）才会写入设置。点击**取消**或关闭卡片不会保存草稿改动。

### 添加自定义模型 API（CustomProviderCard）

1. 打开 **设置 > 模型**，点击**添加模型提供商**，切换到**自定义模型 API** 模式（另一模式为**第三方模型提供商**）。
2. 填写 **Provider ID**、**API 协议**（英文 **API protocol**）、**API 地址** 和可选 API key。
3. 点击**获取可用模型**，勾选模型后点击**更新列表**。
   - 原版 `adopt()` 会立即把候选的 `contextWindow`、`maxTokens` 和 `input` 放入新增模型行；来自实时列表的候选也会更新该卡片的 `inheritedCatalog` 输入类型默认值。
   - 原版 `adopt()` 在更新列表时已把 `contextWindow`、`maxTokens` 和 `input` 放入模型行。点击**创建提供商**（英文 **Create provider**）时，本插件的 `writeSettings` **不会**重写这些字段：只在某行没有自身 `reasoningEfforts` 属性时，才按协议补入候选披露的 `reasoningEfforts`。你在行上设置或修改的值——改过的 `contextWindow`/`maxTokens`（包括已清空的字段）、取消勾选的输入类型、自定义推理等级线上值、候选为 `reasoningEfforts: false` 但你手动打开推理开关得到的等级映射、或行上显式写的 `reasoningEfforts: false`——都会原样保留。创建后重新打开**编辑**即可查看。
   - **仅此表单的首次创建前细微边界：** 原版创建表单用删除 `reasoningEfforts` 键来表示推理关闭。若首次创建前把某已采用行的推理开关先打开再关回，行上该键保持缺省，创建时就会补入候选披露的 `reasoningEfforts`（规避方法：创建后再切换开关，或改等级值而不是关开关）。在现有提供商**编辑**卡片中，更新列表后关闭推理再点**保存**是 100% 保留的（编辑卡片走选择窗口打开时的 `setPath` 加上所见即所存的 `writeSettings` 透传）。
4. 点击**创建提供商**。若首次创建失败（例如凭据写入或网络问题），随后手动调整了模型行再重试创建，早先的快照不会把你的手动调整覆盖回去。

### 界面保持不变的部分

- 模型选择窗口的结构与控件完全沿用原版：搜索框、默认勾选规则、全选/取消全选、至少保留一个勾选项的保护、取消按钮与**更新列表**按钮都不变；不新增窗口内的元数据列、不改 DOM 结构、不添加任何自定义 CSS，元数据字段值在点击**更新列表**后落到模型行上。
- 窗口内唯一的文案变化是在原版说明段落末尾追加一句本地化说明：插件通过包装的翻译函数 `t`（用 `useMemo` 记忆化）只处理 `fetchDescription` 这一个键，其余键和参数原样透传。追加的说明（支持中文与英文，每次调用时按 `t('fetchModels') === '获取可用模型'` 动态判断语言，其他语言回退英文，按钮名实时取自 `t('fetchAdopt')`、`t('apply')` 与 `t('create')`）明确告知用户：**更新列表**会把本次获取的上下文窗口与最大输出写入**新增行**，并更新**所有勾选模型行的输入类型与推理等级**（已存在行的容量保持不变，仅修改草稿），可在展开行查看或调整后再由**保存**（现有提供商）或**创建提供商**（自定义模型 API）写入设置。
- 子插槽 `settings.models.provider-card` 与 `settings.models.footer` 保持原有注册、权限校验与渲染，因为插件是**原地**修改现有 `settings.section` 条目对象（只替换 `entry.component`），而不是重新注册第二个 `models` 条目。
- 语言切换、store 刷新、模型行增删/重置、schema 校验和最小路径写入 `pathOps` 均为原版行为。

## 工作原理

### Host 部分（`index.js`）

- `apply(ctx, config)` 通过 `ctx.inject(['webServer', 'llm'], scoped => ...)` 动态注入（不声明静态 `inject`，因此缺少可选的 `settings` 或 `credentials` 服务不会让插件整体失效）。
- 在 fiber 仍处于激活状态时，捕获并绑定 `llm.discoverModels`、`listConfigurableProviders`、`settings.describe`、`credentials.resolve` 和 `webServer`。HTTP handler 闭包只引用这些绑定后的函数和普通配置值，绝不访问 `ctx.llm` 等 Cordis 服务代理——因为 HTTP 回调执行时原注册 fiber 已不在当前上下文。
- 路由注册包裹在 `ctx.effect` 内，调用 `webServer.register({ kind: 'prefix', path: '/dsh-model-discovery', auth: 'required', handler })`，并在 effect 清理函数里释放路由。这样插件卸载或 HMR 重载会干净地注销前缀，不会在下次注册时报前缀重复。

### 浏览器部分（`client.js`）

- 调用 `window.__ModuleLoader__.load({ id: 'dsh-model-discovery-metadata', factory(require) { ... } })` 注册惰性工厂，返回 CommonJS 导出 `{ name, inject: ['slots'], apply }`，与 Cordis 客户端加载器的 `unwrapExports` 和 `registry.use` 契约一致。
- 通过 `ctx.slots.entriesOfSlot('settings.section')`（必要时回退 `ctx.slots.entries`）找到 `options.id === 'models'` 的获胜条目，原地替换 `entry.component` 为包装组件；包装组件带有 `__modelDiscoveryMetadata` 与 `__originalComponent` 标记。
- 包装组件在 `useSyncExternalStore` 上订阅每次插件激活独立的版本源，并用 `useMemo` 记忆包装后的 `operations` 与 `schema`，底层用 `WeakMap` 按原始对象缓存。相同原始对象始终映射到同一个包装对象，避免 `ModelListEditor` 的 effect 依赖变化造成死循环或重复挂载探测，并在重挂载间保留探测去重状态。
- 协调逻辑由立即执行的 `ensureWrapped()`、`ctx.slots.inject('settings.section', ...)` 和 `ctx.slots.subscribe('settings.section', ensureWrapped)` 驱动，并放在 `ctx.effect` 中管理生命周期。只在真正替换 `entry.component` 时调用底层槽位的 `markDirty`（在 `try/catch` 中可选访问 `_core`）并触发版本源通知。effect 清理时先退订并释放注入，只对仍指向本包装组件的条目恢复 `entry.component` 为原 `ModelsSection` 组件，再触发重渲染。

## 列表 URL、请求头与凭据

### 列表 URL 规则（沿用 llm-pi-ai 原版约定）

设 `base` 为去掉首尾空白并去掉末尾所有 `/` 的有效 baseURL。

| 协议（`api`） | 列表 URL |
|---|---|
| `google-generative-ai` | `${base}/models?pageSize=1000` |
| `anthropic-messages` | `${root}/v1/models?limit=1000`，其中 `root = base.endsWith('/v1') ? base.slice(0, -3) : base` |
| `openai-completions`、`openai-responses` 或任何其他协议 | `${base}/models`（保留 `/compatible-mode/v1` 等自定义前缀路径） |

### 有效字段取值

- **有效 baseURL：** 非空去空白的 `request.baseURL` → profile `baseURL` → 匹配目录项的 `defaultBaseURL`。必须解析为带有效主机名的 `http:` 或 `https:` URL。
- **有效列表协议（api）：** 非空 request.api → 非空 profile.api → 当 request.provider 是有目录模型的目录路由时，由已安装 pi-ai 目录模型条目的 api 字段推断共享协议（全部目录模型同一协议 → 该协议；OpenAI 家族 openai-completions 与 openai-responses 混合 → openai-completions），通过惰性 import（模块 @deepseek-ai/dsh-llm-pi-ai/src/catalog.ts）加载（在 esbuild 中标记 external，放在 try/catch 中，每个插件实例缓存一次加载 Promise；裸导入失败时回退按 profileContext.installAnchor 定位安装目录解析模块，兼容符号链接/链接插件真实路径）→ 仅在目录协议不可用时按主机名提示（api.anthropic.com → anthropic-messages，generativelanguage.googleapis.com → google-generative-ai）→ openai-completions。Host 成功响应（source: listing 和 source: fallback）都带顶层 api（有效协议）；浏览器端把 data.api 存入采用快照（缺省时回退 request.api 再回退 openai-completions），因此即使请求未带 api，客户端按协议过滤 reasoningEfforts 时也能对 Gemini 目录路由应用 levelsOnly 规则。
- **已存 profile 查找：** 使用 `settings.describe()` 描述符（`ns` 与有效配置 `value`）以及 `llm.listConfigurableProviders()` 目录项，按 `request.provider` 匹配目录项（多个条目共享路由时优先 `entry.settingsNs === request.settingsNs`）。先取 `d.ns === entry.settingsNs` 的描述符，按 `entry.settingsPath` 取子对象（`settingsPath` 为空数组时 `descriptor.value` 本身就是 profile）；找不到再回退到 `d.ns === request.settingsNs` 的描述符。

### 凭据与请求头优先级

1. 以已存 `profile.headers`（仅字符串键值对）初始化请求头，设置 `accept: application/json` 与 `user-agent`（配置项 `userAgent`）。
2. 若草稿 `request.apiKey` 去空白后非空，优先使用它（覆盖一切存储凭据，且完全不调用存储凭据解析）。否则若设置了 `profile.apiKeyEnv`，在 Host 上通过 `credentials.resolve(ref)` 解析并取其 `.value`。只有当 `profile.apiKeyEnv` **未定义**时，才检查目录项 `nativeAuth.env` 中的环境变量（取第一个非空的 `process.env` 值）。
3. 若指定了 `profile.apiKeyEnv` 但凭据缺失或解析失败，**不会**回退到无关环境变量，而是直接进入原版回退发现（原版会解析同一引用并给出原生错误诊断）。
4. 在已存请求头之上叠加协议鉴权头：
   - `google-generative-ai`：有 key 时设 `x-goog-api-key: <key>`。
   - `anthropic-messages`：设 `anthropic-version: 2023-06-01`，有 key 时设 `x-api-key: <key>`。
   - 其他协议：有 key 时设 `authorization: Bearer <key>`（覆盖已存的 Authorization 头）；无 key 时保留 `profile.headers` 中原有的 `authorization` 头。

所有 API key 在构造请求头前都会去除首尾空白，并校验为可打印非空格 ASCII 字符（`0x21`–`0x7E`）。

## 支持的列表 JSON 结构

| 结构 | 根字段 | 模型 id 规则 |
|---|---|---|
| OpenAI / Anthropic 数组 | `data: [...]` | 非空 `entry.id`（缺少有效 id 的条目跳过；绝不拿 `name` 充当 id） |
| 通用 `models` 数组 | `models: [...]` | 非 Gemini：非空 `entry.id`。Gemini：`entry.name` 去掉开头 `models/`（缺省回退 `entry.id`）。 |
| `models` 对象映射 | `models: { "<id>": {...} }` | **映射键名**就是模型 id（键名为空时回退 `entry.id`；Gemini 上依次取键名、去掉前缀的 `entry.name`、`entry.id`）。只读取非数组的普通对象值。 |

- 每个条目必须是非数组普通对象。按 id **去重并保留端点首次出现顺序**。
- 合并前的显示名：非 Gemini 依次读 `name` → `display_name` → `displayName`；Gemini 读 `displayName` → `display_name`（避免把 `models/...` 资源路径当成显示名）。
- 当 `api === 'google-generative-ai'` 时，若 `supportedGenerationMethods` 是数组且不包含 `'generateContent'`（包括空数组 `[]`），跳过该条目；未提供该数组的条目保留。
- 合法的空列表（如 `{ "data": [] }` 或 `{ "models": [] }`）视为**成功的列表**，返回 `{ "ok": true, "source": "listing", "models": [] }`，原版界面随即显示标准 `fetchEmpty` 提示而不弹出选择窗口。
- 凡是不含 `data` 数组、`models` 数组或 `models` 对象映射的 JSON（例如 HTTP 200 下的 `{}`、`[]`、`null`、`{ "error": "..." }`）都会被判为无法识别的列表并触发标准发现回退。

## 支持的字段路径（与实现常量严格对应的表格）

以下表格列出了 `src/shared/listing.js` 读取的全部候选路径及优先级。“取第一个匹配值”表示某字段一旦在某个路径上得到有效值就停止查找后续路径。

### 上下文窗口 → 候选 `contextWindow`

只接受正整数（`typeof v === 'number' && Number.isInteger(v) && v > 0`）；`0`、负数、小数、数字字符串、布尔值、`NaN`、`Infinity` 都会被拒绝。

| 路径 | 规则 |
|---|---|
| `contextWindow` | 正整数（取第一个匹配值） |
| `context_window` | 正整数（取第一个匹配值） |
| `context_length` | 正整数（取第一个匹配值） |
| `contextLength` | 正整数（取第一个匹配值） |
| `context_size` | 正整数（取第一个匹配值） |
| `max_input_tokens` | 正整数（取第一个匹配值） |
| `maxInputTokens` | 正整数（取第一个匹配值） |
| `limit.context` | 正整数（取第一个匹配值） |
| `limits.contextWindow` | 正整数（取第一个匹配值） |
| `limits.context_window` | 正整数（取第一个匹配值） |
| `limits.context` | 正整数（取第一个匹配值） |
| `inputTokenLimit` | 正整数（取第一个匹配值） |
| `architecture.context_length` | 正整数（取第一个匹配值） |

### 最大输出 token 数 → 候选 `maxTokens`

| 路径 | 规则 |
|---|---|
| `maxOutputTokens` | 正整数（取第一个匹配值） |
| `max_output_tokens` | 正整数（取第一个匹配值） |
| `maxTokens` | 正整数（取第一个匹配值） |
| `max_tokens` | 正整数（取第一个匹配值） |
| `max_completion_tokens` | 正整数（取第一个匹配值） |
| `limit.output` | 正整数（取第一个匹配值） |
| `limits.max_output_tokens` | 正整数（取第一个匹配值） |
| `limits.max_tokens` | 正整数（取第一个匹配值） |
| `limits.output` | 正整数（取第一个匹配值） |
| `top_provider.max_completion_tokens` | 正整数（取第一个匹配值） |
| `outputTokenLimit` | 正整数（取第一个匹配值） |
| `output_limit` | 正整数（取第一个匹配值） |

### 接受的输入类型 → 候选 `inputModalities` → 模型行 `input`

1. **数组路径（严格按以下优先级）：** 第一个至少产出一个可识别 token 的数组生效。

| 优先级 | 数组路径（值必须是数组） |
|---|---|
| 1 | `input_modalities` |
| 2 | `inputModalities` |
| 3 | `input_types` |
| 4 | `inputTypes` |
| 5 | `accepted_input_types` |
| 6 | `acceptedInputTypes` |
| 7 | `architecture.input_modalities` |
| 8 | `modalities.input` |
| 9 | `modalities` |
| 10 | `capabilities.input_modalities` |
| 11 | `capabilities.input` |
| 12 | `capabilities.modalities` |
| 13 | `inputs` |

   可识别的字符串 token（去空白、转小写）：
   - 图像类：`image`、`images`、`vision`、`image_input`、`image-input`。
   - 文本类：`text`、`txt`。
   - 忽略其他 token：如 `audio`、`video`、`pdf`、`file` 等。
   - 结果映射：含图像 token → `["text", "image"]`；否则（含文本 token）→ `["text"]`。`"text"` 始终包含且排在第一位。
   - **明确记录的回退选择：** 若数组存在但不含任何可识别 token（例如 `["audio"]` 或 `[]`），提取器会**继续查找后续数组路径以及布尔标志**，而不是仅凭纯音频列表猜测为纯文本。

2. **正向视觉标志与特性标签（仅在所有数组都未命中时检查）：**
   - `=== true` 标志：`supports_vision`, `supportsVision`, `vision`, `is_vision`, `vision_capable`, `supports_images`, `multimodal`, `capabilities.vision`, `capabilities.supports_vision`, `capabilities.image_input`
   - 或 `features` 数组包含（去空白小写匹配）`vision`、`image`、`image_input` 任一值 → `["text", "image"]`。

3. **显式负向视觉标志（仅在正向标志未命中时检查）：**
   - `=== false` 标志：`supports_vision`, `supportsVision`, `vision`, `multimodal`, `capabilities.vision` → `["text"]`。

4. **标量模态字符串字段：**
   - 路径：`modality`, `modality_type`, `modalityType`
   - 值（去空白小写）为 `vision` 或 `multimodal` → `["text", "image"]`；为 `text` → `["text"]`。

5. 都不满足时候选省略 `inputModalities`；Host 合并阶段若离线目录中同 id 条目有合法的 `inputModalities`，则用目录值补齐。

### 推理等级 → 候选 `reasoningEfforts`（以及信息字段 `reasoningLevels`）

按**固定优先级**提取，一旦某条规则给出结果（包括 `false`），就不再继续后面的规则：

1. **显式等级数组（第一个值为数组的路径生效——包括空数组 `[]`，空数组结果对应 `reasoningEfforts: false`）：**

| 优先级 | 数组路径（值必须是数组） |
|---|---|
| 1 | `reasoning_efforts` |
| 2 | `reasoning_levels` |
| 3 | `reasoningLevels` |
| 4 | `supported_reasoning_efforts` |
| 5 | `supportedReasoningEfforts` |
| 6 | `thinking_levels` |
| 7 | `thinkingLevels` |
| 8 | `thinking_efforts` |
| 9 | `thinkingEfforts` |
| 10 | `supported_thinking_levels` |
| 11 | `reasoning.efforts` |
| 12 | `reasoning.levels` |
| 13 | `reasoning.supported_levels` |
| 14 | `reasoning.supported_efforts` |
| 15 | `thinking.levels` |
| 16 | `thinking.efforts` |
| 17 | `capabilities.reasoning_levels` |
| 18 | `capabilities.thinking_levels` |
| 19 | `capabilities.reasoning_efforts` |
| 20 | `capabilities.reasoning.levels` |
| 21 | `capabilities.reasoning.efforts` |

   这些路径上非数组的值（例如字符串 `"high"` 或 `null`）**不会**被当成空数组，而是继续检查后续数组路径和后续步骤。

2. **映射或布尔 false 字段（按顺序检查 `entry.reasoningEfforts`、`entry.reasoning_efforts`）：**
   - 值为 `=== false` → `false`（显式非推理模型）。
   - 普通非数组对象 → 视为等级到线上值的映射。

3. **显式负向布尔标志（`=== false`）：**
   - 路径：`reasoning`, `supports_reasoning`, `supportsReasoning`, `is_reasoning`, `thinking`, `supports_thinking`, `supportsThinking`, `capabilities.reasoning`, `capabilities.thinking`
   - 任一命中 → `reasoningEfforts: false`。

4. **正向推理指示：**
   - 以下路径上的 `=== true` 标志：`reasoning`, `thinking`, `supports_reasoning`, `supportsReasoning`, `is_reasoning`, `supports_thinking`, `supportsThinking`, `capabilities.reasoning`, `capabilities.thinking`, `capabilities.supports_reasoning`
   - `entry.reasoning` 为普通非数组对象，且 `enabled !== false`、`supported !== false`（其等级数组若有会在第 1 步已处理）。
   - `supported_parameters` 数组包含（去空白小写匹配）`reasoning`、`reasoning_effort`、`include_reasoning` 任一 token。
   - `features` 数组包含（去空白小写匹配）`reasoning` 或 `thinking`。
   - 命中任一正向指示后，使用 `defaultReasoningLevels`（默认 `low`、`medium`、`high`）并按协议规则过滤排序生成映射。

5. **未披露：** 候选对象上**完全省略** `reasoningEfforts` 键（客户端用 `"reasoningEfforts" in candidate` 判断披露）。离线目录中的推理信息也不会被抄进来——省略字段让 pi-ai 继承内置目录的推理能力（`resolveModelReasoning`）。

当 `reasoningEfforts` 为对象映射时，候选还会附带信息字段 `reasoningLevels`（按规范升级顺序排列的键名列表），该数组不会写入模型行。

#### 等级 token 归一化

列表里的等级名称先去空白、转小写：

- `off` / `disabled` → 键 `off`（默认线上值 `null`）
- `none` → 键 `off`，偏好线上值 `"none"`
- `minimal` / `min` → `minimal`；`low` → `low`；`medium` / `med` → `medium`；`high` → `high`
- `xhigh` / `x-high` / `x_high` / `extra-high` / `extrahigh` → `xhigh`
- `max` / `maximum` → `max`
- 未识别 token 忽略。

输出键按首次出现去重（首次出现的线上值拼写生效），并按 `THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"]` 顺序排列。

#### 协议校验规则（llm-pi-ai schema + pi-ai resolveModelReasoning + Gemini levelsOnly）

- **非 Gemini 协议：**
  - 非 `off` 等级必须对应非空字符串线上值；`off` 可为 `null` 或非空字符串（如 `"none"`）。至少要有一个非 `off` 键，否则结果为 `false`（绝不会输出非法的仅 `{ off: ... }` 映射或 `{}`）。
  - `levels` 类型：每个归一化等级取偏好线上值（`off` 为 `null`，`none` 为 `"none"`，思考等级为等级名）。
  - `map` 类型：合法的字符串线上值（以及 `off` 的 `null`）原样保留；缺失或非法值回退为该等级名（`off` 回退 `null`）；不在 `THINKING_LEVELS` 内的键（经别名归一化后仍不在的）被丢弃。
  - 客户端采用到模型行时会针对目标协议重新过滤候选映射（`refilterReasoningEfforts`）：去掉非法线上值和非 `THINKING_LEVELS` 键；若没有非 `off` 键则结果为 `false`。
- **`google-generative-ai`（Gemini）的 `levelsOnly` 规则：**
  - 允许的键**只有** `GEMINI_LEVELS = ["minimal", "low", "medium", "high", "xhigh"]`——**没有 `off`**。
  - 每个值都等于等级键本身（`value === key`，绝不为 `null` 或自定义字符串）。显式 `false`（非推理）依然允许并保留。
  - 仅正向布尔且无等级列表时，取 `defaultReasoningLevels` 中属于 `GEMINI_LEVELS` 的部分（若过滤后为空则回退到 `low/medium/high`）。
  - 非空等级列表经 Gemini 过滤后为空时，只有当原列表披露过非 `off` 的思考等级 token（如 `max`）才回退到过滤后的默认等级；否则返回 `false`。显式空数组 `[]` 返回 `false`。
  - Gemini 上的 `map` 类型只保留 `GEMINI_LEVELS` 键并写成 `key: key`（一个都不剩时返回 `false`）。
- **推理支持为正向但未列出等级时的默认值：** `["low", "medium", "high"]`，可通过 Host 配置 `defaultReasoningLevels` 覆盖（经过同一构建器归一化、去重和协议过滤）。

## 逐字段合并优先级与回退行为

1. **候选来自实时列表**（不会把端点没列出的纯目录模型塞进来），保留去重后的端点顺序。
2. 对每个候选 id，与同 id 的离线目录项合并：
   - `inputModalities`：**实时列表显式输入类型优先** → 否则离线目录 `inputModalities`（归一化为 `["text"]` 或 `["text", "image"]`）→ 否则省略。
   - `contextWindow` / `maxTokens`：实时列表正整数优先 → 否则目录正整数 → 否则省略。
   - `name`：列表名称 → 目录名称 → 模型 id。
   - `reasoningEfforts`：**仅**当实时列表披露了推理能力时才写入；列表沉默时绝不根据目录或默认值编造。
3. **离线目录来源：** 调用绑定后的 `llm.discoverModels(settingsNs, { provider })`，对象里**只有** `provider` 一个键。原版 `llm-pi-ai` 发现对该形状直接从内置目录离线返回（未知路由在发网络请求前就因缺 baseURL 抛错），调用包在 `try/catch` 中。
4. **主要请求失败时的标准回退：** 网络错误、超时、非 2xx 响应（401/403 诊断中带 `; check the API key`）、超过字节上限、非 JSON、列表结构无法识别、凭据含非法请求头字符、已指定存储凭据缺失等情况，Host 会调用原版 `llm.discoverModels(settingsNs, request)` 并传入草稿请求字段；成功时返回 `{ ok: true, source: "fallback", models: [...] }`（干净透传 `id`、`name?`、`contextWindow?`、`maxTokens?`、`inputModalities?`，以及 stock 条目上本就存在的 `reasoningEfforts`/`reasoningLevels`）。
5. **两者都失败：** 返回 HTTP 200 `{ "ok": false, "error": "<脱敏后的消息>" }`。浏览器包装层将其映射为 `{ kind: "refused", message }`，由原版 `ModelListEditor` 正常展示错误文本，不会产生未捕获的 Promise 拒绝。

## 客户端采用状态机、手动修改保护与快照匹配

### 拦截点

- **wrappedSchema.setPath(obj, path, value)（ProviderEditor）**：必须同时满足两点才拦截：(a) path 恰好是 ["models"] 且 value 为数组，并能找到匹配的未过期用户获取快照；(b) 模型选择窗口 Modal 当前处于打开状态（isPickerOpen() 返回 true）。任一条不满足时，直接原样调用 originalSchema.setPath(obj, path, value) 并返回结果，不做任何逐行标记或集合记录。
  - isPickerOpen 支持在状态或 options 中注入，默认使用 defaultIsPickerOpen()：在 try/catch 中安全地通过 document.querySelector 查找 CSS 选择器 div[role="dialog"][class*="fetchDialog"]（原版 ModelListEditor 用带 styles["fetchDialog"] 类名的 Modal 渲染选择窗口；已核对原版 Modal.tsx 在 open 为 false 时返回 null 不挂载 DOM，open 为 true 时在 document.body 上挂载 role="dialog" 节点）。模块顶层绝不访问 document；在 Node/SSR 或异常时返回 false。
  - 为什么确定且无重复执行问题：原版 adoptPicked 在同一个事件里调用 onChange 和 closePicker()。React 把更新批处理后在渲染阶段执行 setDraft 的 setPath updater，在 commit 阶段移除 Modal 之前完成，因此 StrictMode 两次调用期间 Modal 都在 DOM 中（isPickerOpen() 都为 true）。commit 结束后 Modal 消失，之后任何手动改行都会看到 isPickerOpen() 为 false，绝不会被我们的包装层触碰。
  - Modal 打开期间，遮罩层与焦点陷阱阻止用户编辑背景模型行；Cancel、Esc、点击遮罩只会调用 closePicker 关闭窗口（不会调用 onChange）。选择窗口里唯一调用 onChange 的动作就是**更新列表**按钮（adoptPicked）。
- 采用是 `(value, snapshot, obj, priorRows)` 的纯函数（`priorRows` 为更新前 `obj.models` 数组，`priorIds` 取其中普通对象非空字符串 `p.id` 的集合；`computeSetPathRows` 的直接调用默认 `priorRows` 为 `[]`）。对 `value` 中 id 在 `snapshot.byId` 的非 DeepSeek 行：若 `priorIds.has(r.id)`（**保留行**）只更新 `input`（候选 `inputModalities` 为非空合法数组时经 `toDshModalities` 归一化）和 `reasoningEfforts`（用共享 `refilterReasoningEfforts` 按非空 `obj.api` 否则 `snapshot.api` 再否则 `openai-completions` 过滤，结果为 `false` 或非空普通对象时写入）；否则（**新增行**，`!priorIds.has(r.id)`）走完整 `enrichRowFromCandidate` 写入正整数 `contextWindow`、正整数 `maxTokens`、归一化 `input` 以及已披露的 `reasoningEfforts`。保留行的 `contextWindow`、`maxTokens` 与 `name` 绝不写入。不在快照中的行和 DeepSeek 特征键行原样返回，全程不修改任何 Set 状态。

### 更新列表采用策略（新增行 vs 保留行）和所见即所存（WYSIWYG）保存

- **为什么保留行不覆盖容量（容量显示一致性）：** 原版 ModelListEditor 的容量输入框显示值为 `rowState.rows[index]?.editing.get(field) ?? capacitySpelling(...)`。原版 `useModelRows` 中按行保存的 `editing` 文本 Map 在点击更新列表时**不会**为保留行清空（`forget` 只对被移除的行索引执行，且 ModelListEditor 不像 DeepSeekModelsEditor 那样有 onBlur `edit(undefined)`）。若在草稿里改掉保留行的 `model.contextWindow`/`model.maxTokens`，屏幕上仍显示旧输入文本（例如 `999`），而**保存**却会写入另一个数（例如 `131072`）。保留行的 `contextWindow`/`maxTokens` 保持不变即可保证屏幕显示与保存结果永远一致。新增行（位于索引 `>= keptRows.length` 的 `addedRows`）由 `createRow` 生成全新 `RowState`，`editing` 为空，因此列表容量会准确显示。输入类型复选框与推理开关/等级没有 `editing` 文本缓存，在保留行上更新后会立即准确显示（已在 GUI 实测验证）。
- 原版 ModelListEditor 的 `adoptPicked` 本身就不改保留行的容量。本策略与原版保留容量规则保持一致，同时额外从列表刷新保留行的 `input` 和 `reasoningEfforts`，让已配置模型的提供商也能获得输入类型与推理等级。所有结果只写入编辑草稿，只有点击**保存**才会落盘。
- 使用提示：在**更新列表**之后、点击**保存**之前，可以直接在模型行上调整任意字段（容量、输入类型复选框、推理开关或等级线上值），或者点**取消**丢弃整份草稿。想给保留行设置特定容量时，直接在该行容量输入框里输入即可——保存的就是你输入的值。在现有提供商编辑卡片中，**更新列表**之后做的手动修改在点击**保存**时绝不会被插件覆盖。
- **wrappedOperations.writeSettings(ns, ops, expectedRevision) 绝不修改 ProviderEditor 的 models 数组 set-op**（即 `op.value` 本身就是模型数组、path 末尾为 `"models"` 的写入 op，区别于 CustomProviderCard 的整份 profile 创建 op）。这类 op 来自 ProviderEditor 的 pathOps，携带的正是屏幕上当前显示的草稿行；原样透传才能保证**所见即所存**——例如采用后手动关闭了某行推理开关，保存时绝不会把 reasoningEfforts 重新加回去。
- writeSettings **只处理 CustomProviderCard 的整份 profile 创建写入**（op.op 为 "set"、op.value 是普通对象且含数组 op.value.models，且 ns 为 "llm-pi-ai" 或 op.path 含 "providers"；绝不处理 llm-deepseek、DeepSeek 行或带 DeepSeek 特征字段的 profile）。原版 adopt() 已在更新列表时把 contextWindow、maxTokens、input 写进卡片行，因此创建写入**绝不**重写 contextWindow、maxTokens、input 或 name（已清空字段保持缺省，手动修改保持原样）。对匹配快照中 id 在 snapshot.byId 的行：若 snapshot.adoptedIds.has(r.id) 已记录则原样返回该行；否则先把该 id 加入 snapshot.adoptedIds，并且**仅当**候选含 "reasoningEfforts" 且行没有自身的 reasoningEfforts 键（用 `Object.prototype.hasOwnProperty.call(r, 'reasoningEfforts')` 判断）时，通过 `refilterReasoningEfforts(candidate.reasoningEfforts, targetApi)` 计算并按结果设置（结果为 `false` 或非空普通对象时写入，为 `undefined` 时不写入；targetApi 取非空 profile.api，否则 snapshot.api，再否则 openai-completions）。行上已有的 reasoningEfforts（自定义线上值映射或显式 false）一律原样保留。首次 Create 尝试就会把处理过的 id 记入 adoptedIds，因此创建失败后的重试绝不再触碰这些行（重试前的手动调整或删除推理字段均原样保留）。
- **仅自定义卡片首次创建前的残余边界：** 原版创建表单通过删除 `reasoningEfforts` 键表示推理关闭。若在首次创建前把某行推理开关先打开再关回，行上没有自身 `reasoningEfforts` 键，创建时就会被视为未设置而补入候选披露的 `reasoningEfforts`（规避方法：创建后再关开关，或修改等级值而不关开关）。在现有提供商**编辑**卡片中，更新列表后关闭推理再点**保存**绝不会被重新加回，100% 保留。
- 只在行真正发生变化时才克隆 op 和 profile 对象（以及 models 数组）；完全没变化时返回**原始 ops 数组引用**。插件源码不做任何逐行标记记录。

### 挂载初始化探测与用户点击获取的区分

ModelListEditor 在挂载 useEffect 中调用 operations.discoverModels(probe.settingsNs, { provider: catalogProvider })（只有 provider 一个键）来加载继承目录的输入默认值；而点击**获取可用模型**按钮则在点击事件处理器里同步调用 operations.discoverModels。（已核对原版 ModelListEditor.tsx 的 fetchModels 在调用它之前没有任何 await）。当 request 中 provider 已定义，且 baseURL、api、apiKey 都**未定义**（注意空字符串 "" 对这些字段也算“已定义”）时：

- 当浏览器提供带布尔 isActive 的 navigator.userActivation 时（例如 Chromium/Helium）：isActive 为 false（挂载 effect 在用户事件派发之外执行）判为**挂载初始化探测**；isActive 为 true（按钮点击处于用户激活态）判为**用户获取**。两种情况下都会把键（settingsNs 加 NUL 分隔符加 request.provider）记入 seenInitProbes 集合。
- 当 navigator.userActivation（或布尔 isActive）不可用时：回退到按本 wrapped-operations 缓存项内 `seen` 集合的 `probeKey`（由 `String(settingsNs)` 加一个 NUL 分隔字符再加 `String(request && request.provider)` 组成，即 settingsNs + provider 键）判定的规则：首次未见的 `probeKey` 判为挂载初始化探测，同一 `probeKey` 的后续调用判为用户获取（两种分支都会写入 `seen`）。

挂载初始化探测会直接原样转发给 originalOperations.discoverModels(settingsNs, request)（离线目录、零额外 GET /models 网络请求、不记录采用快照、保留原版输入默认值加载行为）——在支持 userActivation 的浏览器中，关闭后重新打开卡片的**重挂载**探测同样直接透传。用户获取则请求本插件的 Host 路由，并在成功返回非空候选时记录采用快照。CustomProviderCard 从不发送只有 { provider } 的探测（catalogProvider 为 undefined），且它的 Fetch 点击带有用户激活，因此它的调用全部是用户获取。
注意：浏览器的临时用户激活在点击后会短暂保持一小段时间；如果挂载 effect 恰好在这段窗口内执行，某个只有 { provider } 的挂载调用也可能被视为用户获取（在原版 ModelListEditor 中该挂载回调只更新 inheritedCatalog 和错误提示，**不会**打开选择窗口）。

### 快照结构、容量边界与发起顺序

每个用户获取快照只保存：{ settingsNs, api（Host 响应中的 api，其次 request.api，再次 openai-completions）, baseURL（request.baseURL，若有）, provider（request.provider，若有）, byId: Map<id, candidate>, seq, createdAt, adoptedIds: Set }。

- **快照和候选绝不保存 `apiKey`。** 候选对象本身按显式字段白名单重建（`id`、`name`、`contextWindow`、`maxTokens`、`inputModalities`、`reasoningEfforts`、`reasoningLevels`）。
- **`seq` 与 `createdAt` 在等待 Host 响应之前同步赋值。** 先发起但慢返回的较早请求不会获得比后发请求更新的 `seq`。
- **保留上限：** 最多 **16** 个快照（按发起 `seq` 排序保留最大的 16 个），超过 **30 分钟**的快照会被清理（匹配时也会跳过）。

### 快照选择规则（重叠度、上下文兼容与打分）

该规则防止卡片 A 的获取污染卡片 B（例如仍挂载但隐藏的添加面板或多个提供商卡片），同时支持在已有大量自定义行时采用新获取的一批模型。

给定目标行数组与上下文（`writeSettings` 传入 `ns`、`path`；`setPath` 传入草稿 `profile` 与 `priorRows`），快照必须全部满足以下硬性门槛：

1. **非空目标且含可富化行：** 目标行数组非空，且至少有一行是不带 DeepSeek 键、`id` 为非空字符串的普通对象。
2. **排除 DeepSeek：** `llm-deepseek` 命名空间、DeepSeek 结构行、以及含 DeepSeek 特有顶层字段（`thinking`、`reasoningEffort`、`streamIdleTimeoutMs`、`maxRequestFilesBytes`、`imageOffloadByteQuantum`、`fileUploadConcurrency`）的 profile 一律拒绝。
3. **命名空间兼容：**
   - `ctxNs` 与 `snapshot.settingsNs` 相等 → 兼容。
   - 两者都已知且不等时：两个非 `'llm-pi-ai'` 命名空间永不混用；`'llm-pi-ai'` 与其他非 DeepSeek 命名空间之间，仅在有佐证上下文时允许（`path` 含 `'providers'`、提供商匹配、baseURL 匹配、`snapshot.provider === ctxNs`，或 profile 带 pi-ai 特征字段）。
4. **路径提供商冲突：** 若 `snapshot.provider` 与 `op.path` 中最后一个 `'providers'` 后的字符串段都已定义且不同 → 拒绝。
5. **baseURL 冲突：** 比较去除空白并去掉末尾 `/` 后的 baseURL；若上下文 profile 的 `baseURL` 与 `snapshot.baseURL` 都已定义且不同 → 拒绝。
6. **有效重叠门槛：**
   - `overlap` 为目标可富化行去重后的 `id` 中出现在 `snapshot.byId` 里的个数，要求 `overlap >= 1`。
   - 在 `setPath` 模式下，额外计算新引入的模型 id（目标 `id` 中不在 `priorRows` 的 `id` 集合里的）。设不同新引入 `id` 数为 `n`，其中在 `snapshot.byId` 中的个数为 `k`，当 `n > 0` 时要求：`k >= max(1, floor(0.5 * n))`（单个新 `id` 即 `n = 1` 时 `k >= 1`；`n = 4` 个新行时至少 `2` 个来自该快照）。

在合格快照中分数最高者胜出：

`score = (providerMatch ? 100000 : 0) + (baseURLMatch ? 20000 : 0) + (nsMatch ? 5000 : 0) + overlapNew * 200 + overlap * 10`

（非 `priorRows` 的 `writeSettings` 模式下 `overlapNew` 等于 `overlap`）。同分时取发起 **`seq` 最大**者（绝不按完成先后）。若没有合格快照，`setPath` 和 `writeSettings` 都把调用方的原始值原样传递。

## 隐私、安全与边界限制

- **路由鉴权：** 以 `auth: 'required'` 注册在 `webServer` 上。调用 handler 前由 DSH 校验浏览器会话（cookie），本地与局域网用户都受支持（插件**刻意不限定** loopback 来源地址）。
- **凭据留在 Host：** 存储的 `apiKeyEnv` 凭据在 Host 通过 `credentials.resolve(ref)` 解析。表单中输入的草稿 `apiKey` 与原版发现一样通过已认证的同源 DSH 连接发给 Host 路由，插件绝不把它写入设置或磁盘，也绝不存储草稿 key。
- **密钥卫生：**
  - 插件任何地方都**不记录** API key 或 Authorization 请求头日志，也**不记录**请求体。
  - Key 去空白后必须匹配 `[\x21-\x7E]+`；含非法字符时报干净错误，不回显 key（存储凭据报错只写出引用名 `ref`）。
  - 返回给浏览器的错误文本会剥掉 URL userinfo（`scheme://user:pass@...` → `scheme://...`），把所有长度 `>= 4` 的已知 key 字符串（原始、去空白、URL 编码形式）按最长优先全部替换为 `***`，压缩控制字符，并截断到最多 2000 字符。
  - 快照不含 `apiKey`。
- **GET /models 响应上限：**
  - 字节上限 `maxResponseBytes`（默认 **4194304** = 4 MiB）：先查 `Content-Length`（超限立即取消响应体），再通过 `response.body.getReader()` 统计实际读取字节（在 `finally` 里取消 reader），因此低报长度或 chunked 传输也无法突破上限。非 2xx 响应拒绝并在消息中带状态码，401/403 附带 `; check the API key` 提示。
  - 超时 timeoutMs 通过 AbortSignal.timeout 实现（默认 20000 ms，限制在 1000–120000 ms），按**每次尝试独立计时**分别作用于实时 GET /models 请求**和**原版回退发现调用（回退调用通过第三个参数收到显式 AbortSignal 传给 llm.discoverModels）。因此当实时请求超时且回退也超时时，总耗时被限制在约 2 × timeoutMs 加上少量开销（默认约 40 s；timeoutMs 为 1000 时约 2–3 s），不会让获取按钮的忙碌状态一直卡住。
  - 草稿和有效 baseURL 必须是带有效主机名的 `http:`/`https:` URL；`file:`、`ftp:`、`data:`、`javascript:` 和非法主机在任何网络请求发出前直接返回 `{ ok: false, error }`。
- **入口 POST 上限：** `/dsh-model-discovery/discover` 请求体上限 **64 KiB（65536 字节）**，超过返回 HTTP **413** `{ ok: false, error }`。非法 JSON 或非对象 JSON 返回 **400**。对 `/discover` 或 `/health` 用错 HTTP 方法返回 **405**。其他子路径返回 **404**。
- **响应头：** 所有 handler 响应都是 JSON（`Content-Type: application/json; charset=utf-8`），带 `Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`。

## HTTP 接口

| 方法 | 路径 | 响应 |
|---|---|---|
| POST | /dsh-model-discovery/discover | 请求体为扁平的 settingsNs/provider/baseURL/api/apiKey 字段（也兼容嵌套 settingsNs + request 对象）。返回 200 且 ok: true 的响应包含 source（listing 或 fallback）、api（有效列表协议）与 models 数组；发现被拒绝时返回 HTTP 200 且 ok: false 加 error 字段。 |
| GET | `/dsh-model-discovery/health` | `200 { ok: true, plugin: 'dsh-model-discovery-metadata', version: '1.0.0' }` |

## 可选 Host 配置

配置在 id 为 `model-discovery-metadata` 的插件行上（由插件包 `cordis.patch.yml` 插入）。默认值在 `apply` 中合并，不依赖 schemastery 运行时。

| 键 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| timeoutMs | number | 20000 | 单次尝试的超时毫秒数（AbortSignal.timeout），分别用于实时列表请求**和**原版回退发现（每次尝试各自独立预算）；非有限数值回退 20000，有限数值向下取整并夹在 **1000–120000**。 |
| `defaultReasoningLevels` | string[] | `["low", "medium", "high"]` | 仅披露正向推理标志、未列出等级时使用的默认等级。经同一构建器归一化（支持别名）、去重、排序并按协议过滤（Gemini 用 `GEMINI_LEVELS`）。非法或空覆盖回退 `["low", "medium", "high"]`。 |
| `maxResponseBytes` | integer | `4194304` | 列表响应最大字节数（接受任意正整数，非正整数用默认 4 MiB）。 |
| `userAgent` | string | `"deepseek-harness/0.4.1-alpha.1"` | 请求提供商模型列表时发送的 `User-Agent` 头（必须是可打印 ASCII）。 |

在 profile 的 `cordis.patch.yml` 中覆盖示例：

```yaml
- id: model-discovery-metadata
  config:
    timeoutMs: 30000
    defaultReasoningLevels: [low, medium, high]
    maxResponseBytes: 4194304
    userAgent: deepseek-harness/0.4.1-alpha.1
```

**关于补丁语义：** DSH 加载器对匹配行的 `config` 是**整体替换**（补丁层之间不做深合并）。本插件 `apply` 自己会给未提供的键补默认值，因此部分键覆盖也能安全运行；但仍建议写全你关心的键，避免后续默认值变化带来意外。

## 关闭与卸载

- **临时关闭：** 在 **设置 > 插件** 中关闭该插件（或由运维通过 `plugin_manager` 停用）。
  - Host effect 清理会释放 `/dsh-model-discovery` 路由，再次启用时不会报前缀重复。
  - Client effect 清理会退订插槽监听、释放插槽注入，对仍指向本插件包装组件的条目恢复原始 `ModelsSection` 组件，并触发重渲染。
  - **已保存的模型字段不会被删除。** 关闭插件只是停止增强；已经保存到提供商 profile 里的模型字段仍是合法的 pi-ai 配置（`contextWindow`、`maxTokens`、`input`、`reasoningEfforts`）。
- **卸载：** 在 **设置 > 插件** 点击卸载，或运行 `dsh plugin --profile web remove dsh-model-discovery-metadata`。

## 开发

```sh
npm install
npm run build       # 用 esbuild 打包根 index.js 与 client.js
npm run check       # node --check index.js && node --check client.js
npm test            # pretest 自动构建，然后 node --test 运行 test/*.test.js
npm pack --dry-run  # 检查打包文件列表
```

源码目录：`src/shared/`（纯浏览器安全共享模块）、`src/host/`（Host 发现、回退、HTTP 与 Cordis apply）、`src/client/`（采用状态机、Host 请求与快照、WeakMap 运行时与插槽包装）、`scripts/build.mjs`、`test/`。

## 兼容性说明

- 声明 `engines.dsh: "^0.4.1-alpha.1"`。按 DSH prerelease SemVer 规则，接受 `0.4.1-alpha.1`、后续 `0.4.1` 预发布版、`0.4.1` 正式版与 `0.4.x`，不接受 `0.5.0` 或 `0.3.x`。
- 针对 DSH `0.4.1-alpha.1` 源码开发与验证（核对了 `llm` 的 `LlmRuntime.discoverModels`、`llm-pi-ai` 的 discovery/config/catalog、`ui-settings-models` 的 `ModelListEditor`/`ProviderEditor`/`CustomProviderCard`、`ui-settings` 的 schema 操作以及 `ui-slots`/`ui-renderer` 内部实现）。
- 绝不触碰 `llm-deepseek` 模型行或 profile（同时防护 `llm-deepseek` 命名空间、`inputModalities`/`systemPromptUpdate`/`toolUpdate` 行键以及 DeepSeek profile 特征字段，绝不向 DeepSeek profile 写入 `reasoningEfforts`）。

## 已知限制

- DSH 模型行与 pi-ai `MODALITIES` 只定义了 **`text` 和 `image`**。音频、视频、PDF、文件等其他模态无法表示在 DSH 模型行中，会被忽略。
- 只披露布尔推理开关的提供商无法描述自定义线上值或精确等级集合，会得到默认等级（默认 `low`、`medium`、`high`，可配置）。如果某提供商的 effort 线上拼写与等级名不同，采用后请在保存前编辑行内的等级值，或让列表响应提供显式的 `reasoningEfforts` 映射。
- 候选选择窗口的模型行保持原版（id、tooltip 里的名称、复选框；仅原版说明段落末尾追加上述本地化说明句）。在更新列表时，已存在的保留行容量 `contextWindow`/`maxTokens` 保持原值（因为原版保留行的容量输入框 `editing` 文本不会清空，强改草稿容量会导致显示与保存错位），只有输入类型和推理等级从列表更新。若要改保留行容量，请在点击**保存**前直接在该行输入。
- 在自定义提供商创建卡片上，`contextWindow`、`maxTokens`、`input` 来自原版在更新列表时的 `adopt()`，本插件的 `writeSettings` 只在点击**创建提供商**时补入行上未设置的 `reasoningEfforts`（创建后重开**编辑**可见）。创建不会覆盖容量、输入类型或行上已有的 `reasoningEfforts`，唯一的键缺省边界是：首次创建前把推理开关先开后关会从行上删掉 `reasoningEfforts` 键，此时创建会补入候选的 `reasoningEfforts`（可在创建后再关开关，或改等级值而不关开关来规避）。在现有提供商编辑卡片中，更新列表后关闭推理在保存时 100% 保留。
- 在草稿和已存配置都没有 baseURL 的目录路由上，点击获取与挂载初始化探测发送的参数都是只有 provider 的形状。在支持 navigator.userActivation 的浏览器中，两者按是否处于临时用户激活态区分（挂载 effect 的 isActive 为 false，按钮点击为 true），因此首次挂载和重挂载的探测都会直接透传原版离线发现，而按钮点击会走实时增强发现。当 userActivation 不可用时回退到按 settingsNs + provider 首次记录去重：重挂载的那次只有 provider 的调用会被视为用户获取（在原版 ModelListEditor 中它只更新 inheritedCatalog 与失败提示，**不会**弹出选择窗口）。
