import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const stub = fileURLToPath(new URL('./test/worker-stubs.ts', import.meta.url));

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['test/**/*.test.ts'],
          exclude: ['test/**/*.emu.test.ts'],
        },
      },
      {
        resolve: { alias: { 'cloudflare:workers': stub } },
        test: {
          name: 'emulator',
          // Inline so the alias above also applies inside this dependency.
          server: { deps: { inline: ['@cloudflare/workers-oauth-provider'] } },
          environment: 'node',
          include: ['test/**/*.emu.test.ts'],
          fileParallelism: false,
          testTimeout: 20000,
        },
      },
    ],
  },
});
