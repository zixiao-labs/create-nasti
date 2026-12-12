import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const LINT_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'oxc', label: 'Oxc (Oxlint + Oxfmt)' },
  { value: 'biome', label: 'Biome' },
  { value: 'eslint', label: 'ESLint + Prettier', hint: 'Node 20.19+, 22.13+ (22.x), or 24+' },
] as const

type LintTool = (typeof LINT_OPTIONS)[number]['value']

const generated = ['dist/**', '.nasti/**', 'src/routeTree.gen.ts']
const lockfiles = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock']
const eslintNode22Range = '^22.13.0 || >=24.0.0'

export function eslintNodeRange(requiresNode22 = false) {
  return requiresNode22 ? eslintNode22Range : `^20.19.0 || ${eslintNode22Range}`
}

export function supportsEslint(major: number, minor: number) {
  return (major === 20 && minor >= 19) || (major === 22 && minor >= 13) || major >= 24
}

export function configureTooling(dir: string, tool: LintTool, vue: boolean) {
  const write = (file: string, content: string) => writeFileSync(join(dir, file), content)
  const json = (file: string, data: object) => write(file, `${JSON.stringify(data, null, 2)}\n`)

  switch (tool) {
    case 'none':
      return
    case 'oxc':
      json('.oxlintrc.json', {
        $schema: './node_modules/oxlint/configuration_schema.json',
        ignorePatterns: generated,
      })
      json('.oxfmtrc.json', {
        $schema: './node_modules/oxfmt/configuration_schema.json',
        ignorePatterns: generated,
        semi: false,
        singleQuote: true,
      })
      return {
        devDependencies: { oxlint: '^1.97.0', oxfmt: '^0.82.0' },
        scripts: { lint: 'oxlint .', fmt: 'oxfmt --write .', 'fmt:check': 'oxfmt --check .' },
      }
    case 'biome':
      json('biome.json', {
        $schema: './node_modules/@biomejs/biome/configuration_schema.json',
        files: { includes: ['**', ...[...generated, ...lockfiles].map((path) => `!${path.replace(/\/\*\*$/, '')}`)] },
        formatter: { indentStyle: 'space' },
        javascript: { formatter: { semicolons: 'asNeeded', quoteStyle: 'single' } },
        ...(vue ? { html: { experimentalFullSupportEnabled: true, formatter: { enabled: true } } } : {}),
      })
      return {
        devDependencies: { '@biomejs/biome': '^2.6.10' },
        scripts: { lint: 'biome lint .', fmt: 'biome format --write .', 'fmt:check': 'biome format .' },
      }
    case 'eslint':
      write('eslint.config.mjs', `import js from '@eslint/js'
import tseslint from 'typescript-eslint'
${vue ? "import vue from 'eslint-plugin-vue'\n" : ''}
export default [
  { ignores: ${JSON.stringify(generated)} },
  js.configs.recommended,
  ...tseslint.configs.recommended,${vue ? `
  ...vue.configs['flat/essential'],
  { files: ['**/*.vue'], languageOptions: { parserOptions: { parser: tseslint.parser } } },` : ''}
]
`)
      json('.prettierrc.json', { semi: false, singleQuote: true })
      write('.prettierignore', `${[...generated, ...lockfiles].join('\n')}\n`)
      return {
        devDependencies: {
          eslint: '^10.17.0',
          '@eslint/js': '^10.0.1',
          'typescript-eslint': '^8.75.0',
          // typescript-eslint does not support TS 7 yet.
          typescript: '^6.0.3',
          prettier: '^3.10.2',
          ...(vue ? { 'eslint-plugin-vue': '^10.13.0', 'vue-eslint-parser': '^10.5.1' } : {}),
        },
        scripts: { lint: 'eslint .', fmt: 'prettier --write .', 'fmt:check': 'prettier --check .' },
      }
  }
}
