<div align="center">

# create-nasti

**一行命令创建 [Nasti](https://github.com/zixiao-labs/Nasti) 项目**

*React / Vue / Solid / TanStack Router & Start / Electron 开箱即用*

[![npm](https://img.shields.io/npm/v/create-nasti)](https://www.npmjs.com/package/create-nasti)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

</div>

---

## 用法

```bash
# npm
npm create nasti@latest

# pnpm
pnpm create nasti

# yarn
yarn create nasti

# bun
bun create nasti
```

按提示选择项目目录与模板即可。也可以在命令行直接指定：

```bash
# pnpm / yarn / bun 可直接传参
pnpm create nasti my-app --template react-tanstack

# npm 传参需要加 `--` 分隔
npm create nasti@latest my-app -- --template react-tanstack
```

## 模板

| 模板 | 说明 |
| --- | --- |
| `react-tanstack` | React + [TanStack Router](https://tanstack.com/router) 原生文件式路由，`.lazy.tsx` 手工路由分包（**头牌**） |
| `react` | 最小 React 单页应用 |
| `vue` | Vue 3 单文件组件（SFC） |
| `solid` | Solid 单页应用，原生 JSX 编译与 Solid Refresh |
| `react-start` | React + TanStack Start，原生 SSR 与 server functions（Node ≥22.12） |
| `solid-start` | Solid + TanStack Start，原生 SSR 与 server functions（Node ≥22.12） |
| `electron-react` | Electron 45 ESM 主进程 + React 渲染层，`dev` 直接启动桌面窗口（Node ≥22.12） |

创建完成后：

```bash
cd my-app
npm install        # 若创建时未自动安装
npm run dev
```

Electron 模板中，`npm run dev` 直接启动桌面窗口，`npm run build` 输出 ESM 主进程 `dist/main.mjs`、供沙箱使用的 CommonJS preload `dist/preload.cjs` 和 `dist/renderer/`。构建后可用 `npx electron .` 启动桌面应用。只调试渲染层时可运行 `npm run dev:renderer`；原有 `electron` / `electron:build` 脚本仍可使用。`preview` 仅预览 Web 渲染层，不会启动桌面窗口。

## Nasti 3.1 模板基线

脚手架生成的项目默认基于 **[Nasti](https://github.com/zixiao-labs/Nasti/releases/tag/v3.1.0) ^3.1.0**（Rolldown / Oxc 驱动）。React 使用 ^19.3.1，Solid 使用 Nasti 验证过的 1.9.20。Vue 与 `@vue/compiler-sfc` 一起锁定在 Nasti 3.1 自带编译器的版本 `3.6.0-rc.18`。

`react-tanstack` 使用 Nasti 主包内置的 `tanstackRouter()`，不安装独立的 `@nasti-toolchain/plugin-tanstack`。内置适配不支持自动提取路由组件；模板以 `index.lazy.tsx` / `about.lazy.tsx` 显式保留路由分包。文件路由生成器固定为 `@tanstack/router-generator@1.169.1`，React Router 固定为 1.171.0。

模板使用默认的 JSX / Fast Refresh、Vue SFC 与构建管线，不启用 React Compiler、RSC 或 Vue Vapor Mode。需要时请参考 [Nasti 官方文档](https://github.com/zixiao-labs/Nasti#react-pipeline)。

- **per-chunk CSS 抽取** —— 生产构建按 chunk 自动拆分 CSS、带 hash 文件名并注入 `<link>`，零配置。
- **实验性完整打包 dev 模式** —— SPA 模板（`react` / `react-tanstack` / `vue` / `solid`）内置 `dev:bundle` 脚本，走 Rolldown 原生 dev 引擎提供内存打包产物：

  ```bash
  npm run dev:bundle        # = nasti dev --bundle
  ```

  默认 `npm run dev` 仍是标准开发模式；`dev:bundle` 为 opt-in 尝鲜，HMR 行为以标准 `dev` 为准。

- **调试输出** —— 任意 `nasti` 命令都可加调试 flag 观察内部流程：

  ```bash
  nasti build --verbose         # 全部 nasti:* 命名空间
  nasti dev -d build,hmr        # 仅指定命名空间
  nasti dev -f rolldown         # 按内容过滤
  nasti build --logLevel warn   # 调日志级别
  ```

### TanStack Start

```bash
npm create nasti@latest my-fullstack-app -- --template react-start
# 或 --template solid-start
cd my-fullstack-app
npm run dev
npm run build
npm run preview
```

Start 模板直接使用 Nasti 原生 client / SSR 管线，不调用 Vite。默认从 `src/router.tsx` 的 `getRouter()` 和 `src/routes/` 生成入口，不需要 `index.html`；首页包含 server-function loader 和计数器，Solid 文档壳包含 `HydrationScript`。

这两个模板要求 **Node ≥22.12**。按 [Nasti 3.x 迁移指南](https://github.com/zixiao-labs/Nasti/blob/v3.1.0/MIGRATION_3.0.md)，React / Solid Start 均固定为 1.170.1，React Router 固定为 1.171.0，Solid Router 固定为 1.170.44，`@tanstack/start-plugin-core` 固定为 **1.173.1**，`@tanstack/router-generator` 固定为 **1.169.1**。不要单独升级这些版本：Nasti 依赖上游私有编译器接口。相关编译器依赖均显式安装在生成的应用内。

生产构建输出 `dist/client/` 与 `dist/server/server.mjs`（导出 `{ fetch(request) }`），`nasti preview` 自动提供 SSR。**不要将整个 `dist/` 作为静态目录暴露**，只公开 `dist/client/`。生产平台部署适配由应用负责，preview 不等同于部署插件。

Start 开发模式通过原生客户端模块图提供 React / Solid Refresh，兼容的组件更新（含手工 lazy routes）保留状态；server function 与服务端依赖变化会更新服务端 bundle / RPC 清单并刷新 loader 数据，不重载整个页面。路由增删、环境变量变化、不兼容边界或构建错误恢复仍可能整页重载；服务端编译仍是串行完整构建，并非完全增量 SSR。不包含 RSC、自动路由分包、prerender / SPA mode 或第三方部署插件，也不要再叠加 `tanstackRouter()`。

### Redact（可选）

Redact 不默认启用，也不加入普通模板依赖。React 19 SPA / React Start 项目可显式安装上游已验证的版本：

```bash
npm install @tanstack/redact@0.3.1
```

```ts
// react-start 的 nasti.config.ts
import { defineConfig, tanstackStart, redact } from '@nasti-toolchain/nasti'

export default defineConfig({
  framework: 'react',
  plugins: [tanstackStart(), redact()],
})
```

普通 React SPA 在原配置中添加 `redact()` 即可；Nasti 会自动使用原生 bundled-dev 保持运行时身份一致。Redact 不适用于 Solid；普通 SSR 与浏览器使用相同语义，不代表完整替代 React 的兼容性保证。Start 必须保留 `hydration`、`context` 和 `classComponents` features，使用 `nano` preset 时需显式开启。

## 命令行选项

| 选项 | 说明 |
| --- | --- |
| `-t, --template <name>` | 指定模板：`react-tanstack` / `react` / `vue` / `solid` / `react-start` / `solid-start` / `electron-react` |
| `--pm <name>` | 指定包管理器：`npm` / `pnpm` / `yarn` / `bun`（默认自动探测） |
| `--lint <name>` | 配置 lint 和格式化：`oxc` / `biome` / `eslint` / `none` |
| `--install` / `--no-install` | 是否自动安装依赖（默认询问） |
| `--git` / `--no-git` | 是否执行 `git init`（默认询问） |
| `--overwrite` | 目标目录非空时清空后继续 |
| `-h, --help` | 查看帮助 |

## Lint、格式化和 TypeScript

交互式创建时可选择 **Oxc（Oxlint + Oxfmt）**、**Biome**、**ESLint + Prettier** 或不配置；非交互模式未指定 `--lint` 时不添加工具。

```bash
npm create nasti@latest my-app -- --template vue --lint biome
cd my-app
npm run lint        # 检查代码
npm run fmt         # 写入格式化结果
npm run fmt:check   # 仅检查格式，可用于 CI
```

所有模板默认启用 TypeScript `strict: true`。ESLint 选项使用 ESLint 10，额外要求 Node `^20.19.0 || ^22.13.0 || >=24.0.0`，并使用 `typescript-eslint` 支持的 TypeScript 6；其余选项使用 TypeScript 7。Vue 模板中，Oxlint 检查 SFC 脚本而不检查模板表达式；Biome 启用实验性的完整 SFC 支持，ESLint 则使用 Vue 插件。

## 包管理器

脚手架通过 `npm_config_user_agent` 自动探测你使用的包管理器（npm / pnpm / yarn / bun），安装命令与「下一步」提示都会与之匹配。也可用 `--pm` 显式指定。

安装依赖期间显示动态 spinner 和耗时；CI 中使用简化日志。安装失败会显示错误原因及最近的安装日志，并保留生成的项目和手动安装命令。按 Ctrl+C 可取消安装，不会继续初始化 Git 或显示成功提示。

## 系统要求

- Node.js **^20.19.0 或 ≥ 22.12.0**，与 Nasti / Rolldown 的运行要求一致（不支持 Node 21）。
- `react-start`、`solid-start` 和 `electron-react` 模板另需 **Node ≥22.12**；旧 Node 会在生成文件、安装依赖前得到明确错误。
- `electron-react` 模板默认安装 **Electron ^45.7.0**，主进程 / Preload 的编译目标仍为 `node22`。

## 开发与验证

```bash
npm ci
npm run typecheck
npm test
npm run test:templates
```

`npm test` 覆盖七套模板生成、TypeScript 严格模式、lint 工具选择、Start 和 Electron 的 Node 版本限制，以及包管理器和安装进度等回归场景，不访问网络。

`test:templates` 在临时目录中生成七套模板，联网安装真实依赖并验证生产构建、TypeScript 检查、开发入口及三种 lint / 格式化配置。Start 额外验证 dev / preview 的 SSR、server-function loader、深层路由、客户端资源与非公开文件隔离。此脚本不运行浏览器 hydration / 点击测试。Electron 额外验证开发和生产的主进程与 preload 产物，但不下载或启动桌面二进制。

## License

[MIT](./LICENSE) - Made by [zixiao-labs](https://github.com/zixiao-labs)
