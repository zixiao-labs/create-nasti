import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { stripVTControlCharacters } from 'node:util'

const root = fileURLToPath(new URL('..', import.meta.url))
const workspace = await mkdtemp(join(tmpdir(), 'create-nasti-smoke-'))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const env = { ...process.env, CI: 'true', ELECTRON_SKIP_BINARY_DOWNLOAD: '1', npm_config_loglevel: 'warn' }

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd, env, stdio: 'inherit', shell: process.platform === 'win32' && command === npm,
    })
    child.once('error', reject)
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} exited with ${code}`)))
  })
}

async function checkServer(project, template, command = 'dev') {
  const isStart = template.endsWith('-start')
  // Nasti preview prints the configured port, not the assigned port when it is 0.
  const listener = createServer()
  await new Promise((resolve, reject) => {
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', resolve)
  })
  const port = listener.address().port
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()))
  const nasti = join(project, 'node_modules/@nasti-toolchain/nasti/bin/nasti.js')
  const server = spawn(process.execPath, [nasti, command, '--port', String(port), '--host', '127.0.0.1'], {
    cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let spawnError
  server.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk })
  server.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk })
  server.once('error', (error) => { spawnError = error })
  const closed = new Promise((resolve) => server.once('close', resolve))
  try {
    const deadline = Date.now() + 30_000
    let origin
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError
      origin = stripVTControlCharacters(output).match(/http:\/\/(?:localhost|127\.0\.0\.1):(\d+)/)?.[0]
      if (origin) break
      if (server.exitCode !== null) throw new Error(`${command} server exited:\n${output}`)
      await delay(100)
    }
    assert.ok(origin, `${command} server did not become ready:\n${output}`)
    const response = await fetch(origin, { signal: AbortSignal.timeout(10_000) })
    assert.equal(response.status, 200)
    const html = await response.text()
    if (isStart) {
      assert.match(html, /Hello from the server!/)
      assert.match(html, /count is/)
      const about = await fetch(new URL('/about', origin), { signal: AbortSignal.timeout(10_000) })
      assert.equal(about.status, 200)
      assert.match(await about.text(), /<h1[^>]*>About<\/h1>/)
      const privatePaths = [
        '/server/server.mjs',
        '/.nasti/start/server.ts',
        '/src/routes/index.tsx?raw',
        '/src/routes/index.tsx?tss-serverfn-split',
        '/src/routes/index.tsx?x=tss-serverfn-split',
      ]
      if (command === 'preview') privatePaths.push('/src/router.tsx')
      for (const path of privatePaths) {
        const privateFile = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(10_000) })
        assert.equal(privateFile.status, 404, `${command} must not serve ${path}`)
        assert.doesNotMatch(await privateFile.text(), /Hello from the server!/)
      }
      if (command === 'dev') {
        // Start serves compiled client modules for HMR, never raw server handlers.
        for (const path of ['/src/router.tsx', '/src/routes/index.tsx']) {
          const module = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(10_000) })
          assert.equal(module.status, 200, `dev must compile ${path} for the client`)
          assert.match(module.headers.get('content-type') ?? '', /javascript/)
          const code = await module.text()
          assert.ok(code.length > 0)
          assert.doesNotMatch(code, /Hello from the server!/)
        }
      }
      const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1])
      assert.ok(scripts.length > 0, `SSR response must reference a client script:\n${html}`)
      if (command === 'preview') {
        assert.ok(scripts.some((src) => /\/assets\/[^"]+\.js$/.test(src)), 'preview must use built client assets')
      }
      for (const script of scripts) {
        const clientAsset = await fetch(new URL(script, origin), { signal: AbortSignal.timeout(10_000) })
        assert.equal(clientAsset.status, 200, `${command} must serve ${script}`)
        assert.match(clientAsset.headers.get('content-type') ?? '', /javascript/)
        const code = await clientAsset.text()
        assert.ok(code.length > 0)
        assert.doesNotMatch(code, /Hello from the server!/)
      }
      console.log(`${command} SSR, server-function loader, routes and client assets verified: ${template}`)
      return
    }
    assert.match(html, /<div id="app"><\/div>/)
    const entry = template === 'vue' ? '/src/main.ts' : '/src/main.tsx'
    const module = await fetch(new URL(entry, origin), { signal: AbortSignal.timeout(10_000) })
    assert.equal(module.status, 200)
    assert.match(await module.text(), template === 'vue' ? /createApp/ : template === 'solid' ? /render/ : /createRoot/)
    const component = template === 'vue' ? '/src/App.vue' : template === 'react-tanstack' ? '/src/routes/index.lazy.tsx' : '/src/App.tsx'
    const transformed = await fetch(new URL(component, origin), { signal: AbortSignal.timeout(10_000) })
    assert.equal(transformed.status, 200)
    assert.ok((await transformed.text()).length > 0)
    console.log(`Dev entry and component verified: ${template}`)
  } finally {
    server.kill('SIGTERM')
    const forceKill = setTimeout(() => server.kill('SIGKILL'), 5_000)
    await closed
    clearTimeout(forceKill)
  }
}

async function scaffold(name, template, lint) {
  await run(process.execPath, [
    join(root, 'dist/index.js'), name, '-t', template, '--lint', lint, '--install', '--no-git', '--pm', 'npm',
  ], workspace)
  const project = join(workspace, name)
  await access(join(project, 'node_modules/@nasti-toolchain/nasti/bin/nasti.js'))
  return project
}

async function checkTooling(project) {
  for (const script of ['lint', 'fmt', 'fmt:check']) await run(npm, ['run', script], project)
}

try {
  for (const [template, lint] of [
    ['react', 'none'],
    ['react-tanstack', 'eslint'],
    ['vue', 'eslint'],
    ['solid', 'biome'],
    ['react-start', 'oxc'],
    ['solid-start', 'biome'],
    ['electron-react', 'none'],
  ]) {
    console.log(`\nVerifying ${template}`)
    const project = await scaffold(template, template, lint)
    await run(npm, ['run', 'build'], project)
    if (lint !== 'none') await checkTooling(project)
    await run(npm, ['exec', '--no', '--', 'tsc', '--noEmit'], project)
    if (template.endsWith('-start')) {
      await access(join(project, 'dist/server/server.mjs'))
      await access(join(project, 'dist/client'))
      await checkServer(project, template, 'preview')
    } else {
      const html = template === 'electron-react' ? 'dist/renderer/index.html' : 'dist/index.html'
      assert.match(await readFile(join(project, html), 'utf8'), /<script[^>]*src=/)
    }
    if (template === 'electron-react') {
      // Exercise the desktop dev compiler as well as the normal renderer server,
      // without requiring an Electron binary or GUI on CI.
      await run(npm, ['run', 'dev', '--', '--no-spawn', '--port', '0', '--host', '127.0.0.1'], project)
      for (const dir of ['dist', '.nasti']) {
        const main = join(project, dir, 'main.mjs')
        assert.match(await readFile(main, 'utf8'), /import\.meta\.url/)
        await run(process.execPath, ['--check', main], project)
        await access(join(project, dir, 'preload.cjs'))
      }
    }
    await checkServer(project, template)
  }
  for (const lint of ['oxc', 'biome']) {
    console.log(`\nVerifying Vue tooling with ${lint}`)
    await checkTooling(await scaffold(`vue-${lint}`, 'vue', lint))
  }
  console.log('\nAll seven templates, Start SSR preview and all three lint/format setups passed.')
} finally {
  // Only remove this test's own uniquely allocated workspace.
  await rm(workspace, { recursive: true, force: true })
}
