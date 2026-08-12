import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Determine package manager
const userAgent = process.env.npm_config_user_agent || '';
let packageManager = 'npm';
if (userAgent.includes('bun')) {
  packageManager = 'bun';
} else if (userAgent.includes('pnpm')) {
  packageManager = 'pnpm';
} else if (userAgent.includes('yarn')) {
  packageManager = 'yarn';
}

console.log(`[install-all] Detected package manager: ${packageManager}`);

function findPackageJsons(dir) {
  const results = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      if (file === 'node_modules' || file === '.git' || file === '.husky') {
        continue;
      }
      const pkgPath = path.join(filePath, 'package.json');
      if (fs.existsSync(pkgPath)) {
        results.push(filePath);
      }
    }
  }
  return results;
}

const subdirs = findPackageJsons(rootDir);

for (const subdir of subdirs) {
  const relativePath = path.relative(rootDir, subdir);
  console.log(`\n[install-all] Installing dependencies in: ${relativePath}...`);
  try {
    execSync(`${packageManager} install`, {
      cwd: subdir,
      stdio: 'inherit',
    });
    console.log(`[install-all] ✅ Successfully installed in ${relativePath}`);
  } catch (err) {
    console.error(`[install-all] ❌ Failed to install in ${relativePath}:`, err.message || err);
    process.exit(1);
  }
}
