import { defineConfig } from '@nasti-toolchain/nasti'

export default defineConfig({
  framework: 'react',
  target: 'electron',
  electron: {
    main: 'src/electron/main.ts',
    preload: 'src/electron/preload.ts',
    mainFormat: 'esm',
    // 沙箱中的 preload 仍使用 CommonJS。
    preloadFormat: 'cjs',
    // 主进程 / preload 使用 Node 22 兼容的输出目标
    nodeTarget: 'node22',
    minVersion: 45,
  },
})
