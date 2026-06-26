# 🔥 热词统计与分析系统 v2.0

Hot Word Statistics & Analysis System

基于滑动窗口的实时中文热词统计分析产品。原为中山大学数据结构课程大作业，现已升级为完整的产品级应用。

## ✨ 功能特性

- **🔍 中文分词** — 基于 nodejieba (cppjieba) 的中文分词与词性标注
- **⏱️ 滑动窗口** — 基于时间的滑动窗口，O(1) 词频统计，窗口大小可动态调整
- **📊 Top-K 热词** — 小顶堆维护 Top-K，支持实时查询和动态调整 K 值
- **📈 趋势分析** — 线性回归斜率计算，自动识别上升/下降趋势词
- **🌐 Web 仪表盘** — 实时热词排行、趋势折线图、系统状态监控
- **💬 交互式 CLI** — 命令行 REPL 模式，支持查询、配置、数据加载
- **📡 SSE 实时推送** — Server-Sent Events 向浏览器推送实时数据
- **💾 快照持久化** — JSON 文件存储窗口快照，支持历史查询
- **🛡️ 过滤机制** — 词性过滤、敏感词过滤、停用词过滤、短词过滤

## 🚀 快速开始

### 环境要求

- **Node.js** >= 18.x
- npm >= 9.x

### 安装

```bash
cd hotwords-product
npm install
```

### 运行模式

#### 1. 文件处理模式 (默认)

处理数据文件并输出报告：

```bash
npm run file
# 或
node src/index.js -m file -i data/input/input1.txt -o output.txt
```

#### 2. Web 服务器模式 🌐

启动 HTTP 服务和 Web 仪表盘：

```bash
npm run server
# 或
node src/index.js -m server -p 9580
```

打开浏览器访问 `http://localhost:9580`

> 可同时指定输入文件在后台处理：
> ```bash
> node src/index.js -m server -i data/input/input1.txt
> ```

#### 3. 交互式 CLI 模式 💬

```bash
npm run cli
# 或
node src/index.js -m cli
```

CLI 命令：

| 命令 | 说明 |
|------|------|
| `hotwords [K]` | 查看当前 Top-K 热词 |
| `stats` | 查看系统统计 |
| `trend <词>` | 查看指定词的趋势 |
| `rising [N]` | 查看上升最快的 N 个词 |
| `falling [N]` | 查看下降最快的 N 个词 |
| `window <秒>` | 修改窗口大小 |
| `topk <N>` | 修改 Top-K 数量 |
| `load <文件>` | 加载数据文件 |
| `pause / resume` | 暂停/恢复处理 |
| `quit` | 退出 |

#### 4. 管道模式

从标准输入读取，报告输出到标准输出：

```bash
npm run pipe
# 或
type data\input\input1.txt | node src/index.js -m pipe
```

### 命令行参数

```
选项:
  -c, --config <path>   配置文件路径 (默认: config/config.json)
  -m, --mode <mode>     运行模式: file|server|cli|pipe (默认: file)
  -p, --port <port>     HTTP 服务端口 (默认: 9580)
  -i, --input <file>    输入数据文件路径
  -o, --output <file>   输出报告文件路径
  -w, --window <sec>    窗口大小/秒 (默认: 600)
  -k, --topk <num>      Top-K 数量 (默认: 5)
  -s, --speed <mult>    回放速度倍率, 0=全速 (默认: 0)
  -h, --help            显示帮助
```

## 📡 API 接口

启动服务器模式后，可访问以下 REST API：

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/v1/hotwords?k=10` | 当前 Top-K 热词 |
| GET | `/api/v1/trends` | 上升/下降趋势词 |
| GET | `/api/v1/trends/:word` | 指定词趋势历史 |
| GET | `/api/v1/window` | 当前窗口配置 |
| PUT | `/api/v1/window` | 修改窗口参数 |
| GET | `/api/v1/snapshots` | 历史快照列表 |
| GET | `/api/v1/snapshots/:id` | 加载指定快照 |
| POST | `/api/v1/snapshots` | 手动创建快照 |
| GET | `/api/v1/stats` | 系统统计 |
| POST | `/api/v1/pause` | 暂停处理 |
| POST | `/api/v1/resume` | 恢复处理 |
| GET | `/api/v1/events` | **SSE 流** (实时推送) |
| GET | `/health` | 健康检查 |

## 🏗️ 项目结构

```
hotwords-product/
├── config/                    # 配置文件
│   ├── config.json            # 主配置
│   └── sensitive_words.txt    # 敏感词列表
├── dict/                      # jieba 词典
├── src/
│   ├── index.js               # 入口
│   ├── core/                  # 核心引擎
│   │   ├── frequency-counter.js   # 词频计数器
│   │   ├── sliding-window.js      # 滑动窗口
│   │   ├── topk-heap.js           # Top-K 堆
│   │   ├── hotword-engine.js      # 核心编排器
│   │   └── trend-analyzer.js      # 趋势分析
│   ├── preprocessing/         # 文本预处理
│   │   ├── text-preprocessor.js   # 分词+过滤
│   │   ├── pos-filter.js          # 词性过滤
│   │   └── sensitive-filter.js    # 敏感词过滤
│   ├── io/                    # 数据输入
│   │   ├── file-source.js         # 文件数据源
│   │   ├── stdin-source.js        # 标准输入
│   │   └── timestamp-parser.js    # 时间戳解析
│   ├── server/                # HTTP 服务
│   │   ├── http-server.js         # Express 服务
│   │   ├── api-handlers.js        # REST API
│   │   └── sse-broadcaster.js     # SSE 推送
│   ├── persistence/           # 持久化
│   │   └── snapshot-store.js      # JSON 快照
│   ├── config/
│   │   └── app-config.js          # 配置管理
│   └── cli/
│       └── cli-controller.js      # 交互 CLI
├── web/                       # 前端仪表盘
│   ├── index.html
│   ├── css/dashboard.css
│   └── js/
│       ├── app.js
│       ├── sse-client.js
│       ├── chart-manager.js
│       └── hotword-table.js
├── tests/                     # 测试
├── scripts/                   # 工具脚本
│   └── generate-test-data.js
└── data/                      # 运行时数据
    ├── input/
    └── snapshots/
```

## 🧪 测试

```bash
npm test
```

## 📊 数据格式

输入文件每行格式：

```
[HH:MM:SS] 文本内容
```

示例：

```
[00:00:00] 今天人工智能技术发展迅速
[00:01:00] 人工智能将改变未来生活方式
[00:02:00] 技术创新推动人工智能进步
```

## ⚙️ 配置

编辑 `config/config.json` 自定义系统行为：

```json
{
  "window": { "size_seconds": 600, "report_step_seconds": 60, "top_k": 5 },
  "preprocessing": {
    "pos_filter_mode": "whitelist",
    "allowed_pos_prefixes": ["n","v","i","l","eng"],
    "sensitive_words_file": "config/sensitive_words.txt"
  },
  "server": { "port": 9580, "host": "0.0.0.0" },
  "trend": { "enabled": true, "history_bucket_seconds": 60 },
  "persistence": { "backend": "json", "snapshot_dir": "data/snapshots" }
}
```

## 📝 技术栈

- **运行时**: Node.js v24
- **Web 框架**: Express 5
- **中文分词**: nodejieba (cppjieba Node.js 绑定)
- **前端**: 原生 HTML/CSS/JS + Chart.js 4.x
- **CLI**: Commander + Chalk
- **测试**: Node.js 内置 Test Runner

## 📄 许可

MIT License

---

**原项目**: 中山大学 数据结构与算法大作业 (2025)

**学号**: 24363141 | **姓名**: 陆森森
