/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const pkgJson = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')
) as { version: string };

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'hmw-strict-production-csp',
      transformIndexHtml: {
        order: 'post',
        handler(html, ctx) {
          if (ctx.server) {
            return html;
          }
          return html.replace(
            /<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]*"\s*\/?>/i,
            `<meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`
          );
        },
      },
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkgJson.version),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/pdfjs-dist/')) {
            return 'pdfjs-vendor';
          }
          if (
            norm.includes('/node_modules/@cantoo/pdf-lib/') ||
            norm.includes('/node_modules/pdf-lib/')
          ) {
            return 'pdf-edit-vendor';
          }
          if (
            norm.includes('/node_modules/docx/') ||
            norm.includes('/node_modules/fflate/')
          ) {
            return 'office-vendor';
          }
          if (norm.includes('/node_modules/tesseract.js/')) {
            return 'tesseract-fallback';
          }
          if (
            norm.includes('/node_modules/jsqr/') ||
            norm.includes('/node_modules/qrcode/') ||
            norm.includes('/node_modules/dijkstrajs/')
          ) {
            return 'qr-vendor';
          }
          if (
            norm.includes('/node_modules/react/') ||
            norm.includes('/node_modules/react-dom/') ||
            norm.includes('/node_modules/zustand/') ||
            norm.includes('/node_modules/lucide-react/') ||
            norm.includes('/node_modules/@dnd-kit/')
          ) {
            return 'ui-vendor';
          }
          return undefined;
        },
      },
    },
  },
  optimizeDeps: {
    include: ['@cantoo/pdf-lib'],
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/__tests__/**/*.test.ts'],
  },
});
