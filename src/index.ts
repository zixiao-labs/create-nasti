import * as p from '@clack/prompts'
import pc from 'picocolors'
import mri from 'mri'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { installDependencies, type PackageManager } from './install.js'
import { configureTooling, eslintNodeRange, LINT_OPTIONS, supportsEslint } from './tooling.js'

type TemplateId = 'react-tanstack' | 'react' | 'vue' | 'solid' | 'react-start' | 'solid-start' | 'electron-react'
const PACKAGE_MANAGERS: PackageManager[] = ['npm', 'pnpm', 'yarn', 'bun']

const TEMPLATES: { id: TemplateId; label: string; hint: string; requiresNode22?: boolean }[] = [
  { id: 'react-tanstack', label: 'React + TanStack Router', hint: 'native file-based routing, lazy route splitting' },
  { id: 'react', label: 'React', hint: 'minimal single-page app' },
  { id: 'vue', label: 'Vue 3', hint: 'single-file components' },
  { id: 'solid', label: 'Solid', hint: 'native JSX compilation and Solid Refresh' },
  { id: 'react-start', label: 'React + TanStack Start', hint: 'native SSR and server functions', requiresNode22: true },
  { id: 'solid-start', label: 'Solid + TanStack Start', hint: 'native SSR and server functions', requiresNode22: true },
  { id: 'electron-react', label: 'Electron + React', hint: 'Electron 45 ESM main + React renderer', requiresNode22: true },
]

// Files shipped under template-safe names get renamed on scaffold. `.gitignore`
// must ship as `_gitignore` because npm strips a literal `.gitignore` from a
// published package.
const RENAME: Record<string, string> = {
  _gitignore: '.gitignore',
  _npmrc: '.npmrc',
}

const HELP = `
${pc.bold('create-nasti')} — scaffold a new ${pc.cyan('Nasti')} project

${pc.bold('Usage')}
  npm create nasti@latest ${pc.dim('[dir] [options]')}

${pc.bold('Options')}
  -t, --template <name>   ${pc.dim(TEMPLATES.map((t) => t.id).join(' | '))}
      --pm <name>         ${pc.dim('npm | pnpm | yarn | bun  (default: auto-detect)')}
      --lint <name>       ${pc.dim(LINT_OPTIONS.map((option) => option.value).join(' | '))} (lint + format)
      --install           ${pc.dim('install dependencies without asking')}
      --no-install        ${pc.dim('skip installing dependencies')}
      --git               ${pc.dim('run `git init` without asking')}
      --no-git            ${pc.dim('skip git init')}
      --overwrite         ${pc.dim('overwrite the target directory if non-empty')}
  -h, --help              ${pc.dim('show this help')}
`

function detectPm(): PackageManager {
  const ua = process.env.npm_config_user_agent ?? ''
  if (ua.startsWith('pnpm')) return 'pnpm'
  if (ua.startsWith('yarn')) return 'yarn'
  if (ua.startsWith('bun')) return 'bun'
  return 'npm'
}

const runScript = (pm: PackageManager, script: string): string =>
  pm === 'npm' ? `npm run ${script}` : `${pm} ${script}`

function isEmptyDir(dir: string): boolean {
  if (!existsSync(dir)) return true
  const files = readdirSync(dir)
  return files.length === 0 || (files.length === 1 && files[0] === '.git')
}

function emptyDir(dir: string): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir)) {
    if (entry === '.git') continue
    rmSync(join(dir, entry), { recursive: true, force: true })
  }
}

// Apply the RENAME map recursively to the freshly copied tree.
function applyRenames(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) applyRenames(full)
    else if (RENAME[entry.name]) renameSync(full, join(dir, RENAME[entry.name]))
  }
}

// Customize the copied manifest and index.html for the new project.
function configureProject(dir: string, projectName: string, lint: (typeof LINT_OPTIONS)[number]['value'], template: (typeof TEMPLATES)[number]): void {
  const pkgPath = join(dir, 'package.json')
  if (existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    pkg.name = projectName
    const tooling = configureTooling(dir, lint, template.id === 'vue')
    if (tooling) {
      Object.assign(pkg.devDependencies, tooling.devDependencies)
      Object.assign(pkg.scripts, tooling.scripts)
    }
    if (lint === 'eslint') pkg.engines.node = eslintNodeRange(template.requiresNode22)
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)
  }
  const htmlPath = join(dir, 'index.html')
  if (existsSync(htmlPath)) {
    writeFileSync(htmlPath, readFileSync(htmlPath, 'utf8').replaceAll('PROJECT_NAME', projectName))
  }
}

// Bundled file lives at dist/index.js → templates/ sits next to dist/ at the package root.
const templatesRoot = (): string => fileURLToPath(new URL('../templates', import.meta.url))

function bail(): never {
  p.cancel('Operation cancelled.')
  process.exit(0)
}

async function main(): Promise<void> {
  const argv = mri(process.argv.slice(2), {
    string: ['template', 'pm', 'lint'],
    alias: { t: 'template', h: 'help' },
  })

  if (argv.help) {
    console.log(HELP)
    return
  }

  // Read --install/--no-install and --git/--no-git as a tri-state from raw argv so
  // that "flag absent" reliably means "ask", independent of mri's default semantics.
  const raw = process.argv.slice(2)
  const triState = (name: string): boolean | undefined =>
    raw.includes(`--${name}`) ? true : raw.includes(`--no-${name}`) ? false : undefined
  let install = triState('install')
  let git = triState('git')

  console.log()
  p.intro(pc.bgCyan(pc.black(' create-nasti ')))

  const pm = (argv.pm as PackageManager | undefined) ?? detectPm()
  if (!PACKAGE_MANAGERS.includes(pm)) {
    throw new Error(`Unknown package manager "${pm}". Expected: ${PACKAGE_MANAGERS.join(', ')}.`)
  }
  const lintOption = LINT_OPTIONS.find((option) => option.value === argv.lint)
  if (argv.lint !== undefined && !lintOption) {
    throw new Error(`Unknown lint setup "${argv.lint}". Expected: ${LINT_OPTIONS.map((option) => option.value).join(', ')}.`)
  }

  // 1. Target directory
  let dirArg = argv._[0] != null ? String(argv._[0]) : undefined
  if (!dirArg) {
    const answer = await p.text({
      message: 'Project directory:',
      placeholder: 'my-nasti-app',
      defaultValue: 'my-nasti-app',
    })
    if (p.isCancel(answer)) bail()
    dirArg = (answer || 'my-nasti-app').trim()
  }
  const targetDir = resolve(process.cwd(), dirArg)
  const projectName = basename(targetDir)

  // 2. Overwrite handling
  let clearExisting = false
  if (!isEmptyDir(targetDir) && !argv.overwrite) {
    const action = await p.select({
      message: `${pc.yellow(dirArg)} is not empty. How would you like to proceed?`,
      options: [
        { value: 'cancel', label: 'Cancel' },
        { value: 'overwrite', label: 'Clear the directory and continue' },
        { value: 'ignore', label: 'Ignore existing files and continue' },
      ],
    })
    if (p.isCancel(action) || action === 'cancel') bail()
    clearExisting = action === 'overwrite'
  }

  // 3. Template
  let selected = TEMPLATES.find((t) => t.id === argv.template)
  if (argv.template && !selected) {
    p.log.warn(`Unknown template ${pc.yellow(argv.template)} — please pick one below.`)
  }
  if (!selected) {
    const picked = await p.select({
      message: 'Select a template:',
      options: TEMPLATES.map((t) => ({
        value: t,
        label: t.label,
        hint: t.requiresNode22 ? `${t.hint}, Node >=22.12` : t.hint,
      })),
    })
    if (p.isCancel(picked)) bail()
    selected = picked
  }

  const template = selected.id
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (selected.requiresNode22) {
    if (major < 22 || (major === 22 && minor < 12)) {
      throw new Error(`The ${template} template requires Node.js >=22.12.0. Current: ${process.versions.node}.`)
    }
  }

  // 4. Lint / format
  let lint = lintOption?.value ?? 'none'
  if (!lintOption && process.stdin.isTTY && process.stdout.isTTY) {
    const picked = await p.select({ message: 'Set up linting and formatting?', options: [...LINT_OPTIONS] })
    if (p.isCancel(picked)) bail()
    lint = picked
  }
  if (lint === 'eslint' && !supportsEslint(major, minor)) {
    throw new Error(`ESLint requires Node.js ${eslintNodeRange(selected.requiresNode22)}. Current: ${process.versions.node}. Choose Oxc, Biome or no lint setup on this Node version.`)
  }

  // 5. Scaffold
  const src = join(templatesRoot(), template)
  if (!existsSync(src)) {
    p.log.error(`Template directory not found: ${src}`)
    process.exit(1)
  }
  const scaffold = p.spinner()
  scaffold.start(`Scaffolding into ${pc.cyan(dirArg)}`)
  if (clearExisting) emptyDir(targetDir)
  mkdirSync(targetDir, { recursive: true })
  cpSync(src, targetDir, { recursive: true })
  applyRenames(targetDir)
  configureProject(targetDir, projectName, lint, selected)
  scaffold.stop(`Scaffolded ${pc.cyan(template)} into ${pc.cyan(dirArg)}`)

  // 6. Install dependencies
  if (install === undefined) {
    const ans = await p.confirm({ message: `Install dependencies with ${pc.cyan(pm)}?` })
    if (p.isCancel(ans)) bail()
    install = ans
  }
  let installed = false
  if (install) {
    const result = await installDependencies(pm, targetDir)
    if (result === 'cancelled') {
      process.exitCode = 130
      return
    }
    installed = result === 'installed'
  }

  // 7. Git
  if (git === undefined) {
    const ans = await p.confirm({ message: 'Initialize a git repository?' })
    if (p.isCancel(ans)) bail()
    git = ans
  }
  if (git && !existsSync(join(targetDir, '.git'))) {
    spawnSync('git', ['init'], { cwd: targetDir, stdio: 'ignore', shell: process.platform === 'win32' })
  }

  // 8. Next steps
  const steps = [`cd ${dirArg}`]
  if (!installed) steps.push(`${pm} install`)
  steps.push(runScript(pm, 'dev'))
  let note = steps.map((line) => pc.cyan(line)).join('\n')
  if (lint !== 'none') {
    note += `\n\n${pc.dim('# lint and format:')}\n${pc.cyan(runScript(pm, 'lint'))}\n${pc.cyan(runScript(pm, 'fmt'))}`
  }
  if (template === 'electron-react') {
    note += `\n\n${pc.dim('# build the desktop app:')}\n${pc.cyan(runScript(pm, 'build'))}`
  }
  p.note(note, 'Next steps')
  p.outro(`Done. Happy hacking with ${pc.cyan('Nasti')}!`)
}

main().catch((err) => {
  p.log.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
