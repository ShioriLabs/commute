import { fileURLToPath } from 'node:url'
import globals from 'globals'
import { defineConfig, globalIgnores } from 'eslint/config'
import { includeIgnoreFile } from '@eslint/compat'
import pluginJs from '@eslint/js'
import tseslint from 'typescript-eslint'
import stylistic from '@stylistic/eslint-plugin'
import reactHooks from 'eslint-plugin-react-hooks'

const gitignore = path => includeIgnoreFile(fileURLToPath(new URL(path, import.meta.url)))

export default defineConfig([
  // Whatever git ignores is build output, downloads or scratch. A nested
  // .gitignore is relative to its own folder, hence basePath.
  gitignore('.gitignore'),
  { basePath: 'apps/web', ...gitignore('apps/web/.gitignore') },
  { basePath: 'apps/data-platform', ...gitignore('apps/data-platform/.gitignore') },
  { basePath: 'apps/android', ...gitignore('apps/android/.gitignore') },
  globalIgnores([
    // Session scratch space.
    '**/.remember/**/*',
    // Generated but tracked: formatting these would be undone by the next run.
    'apps/opengraph/src/assets/font.ts',
    'apps/opengraph/src/assets/og-fare-template.ts',
    'apps/data-platform/src/network.ts'
  ]),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  // Globals only matter for plain JS: TypeScript checks undefined names itself.
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: globals.node }
  },
  {
    // generateWordmark.mjs also evaluates code inside a headless browser.
    files: ['apps/data-platform/scripts/**/*.mjs'],
    languageOptions: { globals: globals.browser }
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  stylistic.configs.customize({
    quotes: 'single',
    semi: false,
    indent: 2,
    commaDangle: 'never',
    braceStyle: '1tbs'
  }),
  {
    files: ['apps/web/app/**/*.{ts,tsx}', 'apps/bunmo/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      // A warning: adding a dependency can change behaviour, so each is a decision.
      'react-hooks/exhaustive-deps': 'warn'
    }
  }
])
