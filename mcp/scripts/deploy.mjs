// Deploys the Worker with project values taken from ../.env.local, so no
// project configuration is committed. Usage: npm run deploy [-- --dry-run]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const envFile = join(here, '..', '..', '.env.local');

function readEnv(path) {
  const out = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

let env;
try {
  env = readEnv(envFile);
} catch {
  console.error(`Chýba ${envFile}. Pozri README (Claude konektor).`);
  process.exit(1);
}

const required = {
  FIREBASE_API_KEY: 'VITE_FIREBASE_API_KEY',
  FIREBASE_PROJECT_ID: 'VITE_FIREBASE_PROJECT_ID',
  FIREBASE_AUTH_DOMAIN: 'VITE_FIREBASE_AUTH_DOMAIN',
  GOOGLE_CLIENT_ID: 'MCP_GOOGLE_CLIENT_ID',
  MCP_PUBLIC_URL: 'MCP_PUBLIC_URL',
};
const missing = Object.values(required).filter((k) => !env[k]);
if (missing.length) {
  console.error(`V .env.local chýba: ${missing.join(', ')}`);
  process.exit(1);
}

const publicUrl = new URL(env.MCP_PUBLIC_URL);
if (publicUrl.protocol !== 'https:' || publicUrl.pathname !== '/') {
  console.error('MCP_PUBLIC_URL musí byť https adresa bez cesty, napr. https://spajzly-mcp.nieco.workers.dev');
  process.exit(1);
}

const vars = {
  FIREBASE_API_KEY: env.VITE_FIREBASE_API_KEY,
  FIREBASE_PROJECT_ID: env.VITE_FIREBASE_PROJECT_ID,
  FIREBASE_AUTH_DOMAIN: env.VITE_FIREBASE_AUTH_DOMAIN,
  GOOGLE_CLIENT_ID: env.MCP_GOOGLE_CLIENT_ID,
  MCP_RESOURCE: `${publicUrl.origin}/mcp`,
};

const args = ['wrangler', 'deploy', ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`]), ...process.argv.slice(2)];
const res = spawnSync('npx', args, { cwd: join(here, '..'), stdio: 'inherit' });
process.exit(res.status ?? 1);
