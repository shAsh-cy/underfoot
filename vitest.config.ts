import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/browser/**', 'node_modules/**'],
    maxWorkers: 4,
    testTimeout: 10_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'site/**/*.ts', 'bench/**/*.ts'],
      exclude: [
        '**/contract.ts',
        'site/dist/**',
        'src/core/model.ts',
        'src/core/result.ts',
        'bench/t*/scripts/**',
      ],
      reporter: ['text-summary', 'json-summary'],
      thresholds: {
        lines: 80,
        branches: 80,
        'src/core/**/*.ts': { lines: 90, branches: 90 },
      },
    },
  },
});
