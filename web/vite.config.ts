import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

/** The React plugin treats the i18n folder as a package and bundles it ahead of time, which would make a second copy with its own language setting. */
const oneCopy: Plugin = { name: 'one-copy-of-i18n', enforce: 'post', config: (c) => { c.optimizeDeps!.include = c.optimizeDeps!.include!.filter((x) => !x.startsWith('@i18n')); } };

export default defineConfig({
  // Page text goes through web/src/i18n, which shows it in Nepali when that is chosen.
  plugins: [react({ jsxImportSource: '@i18n' }), tailwindcss(), oneCopy],
  optimizeDeps: { include: ['react/jsx-runtime', 'react/jsx-dev-runtime'] },
  resolve: { alias: { '@i18n': path.resolve(__dirname, 'src/i18n'), '@shared': path.resolve(__dirname, '../shared') } },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000' },
    fs: { allow: ['..'] },
  },
});
