import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    env: { NODE_ENV: 'test', DATA_MODE: 'local', AUTH_MODE: 'local', JWT_SECRET: 'test-secret', AUTO_SEED: '0', UPLOAD_DIR: '../data/test-uploads' },
    testTimeout: 30000,
    fileParallelism: false,
  },
});
