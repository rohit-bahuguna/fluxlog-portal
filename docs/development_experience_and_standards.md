# FluxLog Research: Development Experience, Linting & Formatting Standards

> This document establishes the code quality, linting, formatting, and editor standards 
> for the FluxLog Portal, ensuring long-term code maintainability.

---

## 1. Code Standards Stack Overview

To support a seamless, bug-free developer experience (DX) for anyone contributing to the FluxLog Portal, we need a standardized local toolchain:

```
    Developer IDE (Cursor / VS Code)
               │
    ├── 1. EditorConfig (.editorconfig)
    │      Forces same tab sizes (2 spaces), carriage returns (LF), and charset (UTF-8)
    │
    ├── 2. Code Formatter (.prettierrc)
    │      Formats files on save to guarantee identical coding styles
    │
    ├── 3. Code Linter (eslint.config.js)
    │      Catches type bugs, unused imports, and React/Preact hook violations
    │
    └── 4. Git Hooks (Husky + lint-staged)
           Validates and formats code before committing to GitHub
```

---

## 2. EditorConfig (`.editorconfig`)

Every editor (VS Code, Cursor, WebStorm, etc.) respects a root-level `.editorconfig` file. This prevents developers on Windows (which uses CRLF line endings) from modifying file line endings for developers on Linux/Mac (which use LF line endings).

### Proposed `.editorconfig` content:
```ini
root = true

[*]
indent_style = space
indent_size = 2
end_of_line = lf
charset = utf-8
trim_trailing_whitespace = true
insert_final_newline = true

[*.md]
trim_trailing_whitespace = false
```

---

## 3. Prettier Configuration (`.prettierrc`)

Prettier guarantees that every file follows the exact same formatting rules, preventing "diff noise" in Git commits where lines are marked modified simply due to quote style or spacing changes.

### Proposed `.prettierrc` content:
```json
{
  "semi": false,
  "singleQuote": true,
  "trailingComma": "es5",
  "printWidth": 100,
  "tabWidth": 2,
  "useTabs": false,
  "bracketSpacing": true,
  "arrowParens": "always",
  "endOfLine": "lf"
}
```

---

## 4. ESLint (Flat Config: `eslint.config.js`)

ESLint v9+ uses a simplified, high-performance "Flat Config" structure. We will implement a root-level configuration that handles both:
1.  **TypeScript server rules** (Bun runtime, node APIs).
2.  **Preact UI rules** (Browser DOM, JSX syntax, Preact Hooks lifecycle).

### Installation (in root):
```bash
bun add -d eslint @typescript-eslint/parser @typescript-eslint/eslint-plugin eslint-plugin-preact
```

### Proposed `eslint.config.js` content:
```javascript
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
      'no-unused-vars': 'off', // turned off in favor of TS rule below
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'off', // server requires logs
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
      'eqeqeq': ['error', 'always'],
      'react/jsx-no-duplicate-props': 'off' // custom Preact setup handles this
    }
  }
]
```

---

## 5. Git Hooks (Husky + lint-staged)

To ensure no developer can bypass these linting and formatting rules, we will set up **Husky** and **lint-staged**.

### How it works:
1. When a developer runs `git commit`, Husky intercepts the commit process.
2. It invokes `lint-staged`, which filters files that are currently staged for commit.
3. For `.ts`/`.tsx` files: runs `eslint --fix` and `prettier --write`.
4. For `.css`/`.json`/`.md` files: runs `prettier --write`.
5. If there are no syntax or lint errors, the code is committed successfully. If errors remain, the commit is aborted.

### Setup commands:
```bash
bun add -d husky lint-staged
bunx husky init
```

Add this to `package.json`:
```json
"lint-staged": {
  "*.{js,ts,tsx}": [
    "eslint --fix",
    "prettier --write"
  ],
  "*.{json,css,md}": [
    "prettier --write"
  ]
}
```

---

## 6. Roadmap: Setting Up Standards

We will implement this configuration in **Phase 2 (Branding & Directory Reorganization)** of our project roadmap. Since we are renaming the project directories to `fluxlog-portal` in Phase 2, setting up the new `.editorconfig`, `.prettierrc`, and `eslint.config.js` files at the same time prevents namespace pollution and configuration noise.
