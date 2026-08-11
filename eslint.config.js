import typescriptParser from '@typescript-eslint/parser'
import typescriptPlugin from '@typescript-eslint/eslint-plugin'
import preactPlugin from 'eslint-plugin-preact'

export default [
  // Global Ignored Folders
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'ui/dist/**',
      'scripts/**',
      'migrations/**'
    ]
  },
  
  // 1. Backend Server & Shared TS Files
  {
    files: ['server/**/*.ts', 'server/**/*.js'],
    languageOptions: {
      parser: typescriptParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module'
      }
    },
    plugins: {
      '@typescript-eslint': typescriptPlugin
    },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'off',
      'eqeqeq': ['error', 'always'],
      'curly': ['error', 'multi-line']
    }
  },

  // 2. Frontend Preact UI Files
  {
    files: ['ui/src/**/*.ts', 'ui/src/**/*.tsx'],
    languageOptions: {
      parser: typescriptParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: {
          jsx: true
        }
      }
    },
    plugins: {
      '@typescript-eslint': typescriptPlugin,
      'preact': preactPlugin
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'preact/rules-of-hooks': 'error',
      'preact/no-direct-state-mutation': 'error',
      'eqeqeq': ['error', 'always']
    }
  }
]
