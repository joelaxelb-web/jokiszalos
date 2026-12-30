import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {defineConfig} from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function normalizeViteBasePath(rawBase?: string): string {
  const trimmed = (rawBase ?? '').trim();
  if (!trimmed || trimmed === '/' || trimmed === '//') {
    return '/';
  }
  const stripped = trimmed.replace(/^\/+|\/+$/g, '');
  return stripped ? `/${stripped}/` : '/';
}

export default defineConfig(() => {
  return {
    base: normalizeViteBasePath(process.env.VITE_BASE_PATH),
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 900,
      rolldownOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/recharts/') || id.includes('/victory-vendor/')) {
              return 'vendor-recharts';
            }
            if (id.includes('/lightweight-charts/')) {
              return 'vendor-lwcharts';
            }
            if (
              id.includes('/@solana/') ||
              id.includes('/bs58/') ||
              id.includes('/tweetnacl/') ||
              id.includes('/bn.js/') ||
              id.includes('/buffer/')
            ) {
              return 'vendor-solana';
            }
            if (id.includes('/motion/') || id.includes('/framer-motion/')) {
              return 'vendor-motion';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      ...(process.env.USE_WORKER_PROXY === 'true'
        ? {
            proxy: {
              '/api/analytics/calibration-report': {
                target: process.env.VITE_WORKER_PROXY_TARGET || 'http://127.0.0.1:8787',
                changeOrigin: true,
              },
              '/api/sentiment': process.env.VITE_WORKER_PROXY_TARGET || 'http://127.0.0.1:8787',
              '/api/metrics': process.env.VITE_WORKER_PROXY_TARGET || 'http://127.0.0.1:8787',
              '/api/bait-risk': process.env.VITE_WORKER_PROXY_TARGET || 'http://127.0.0.1:8787',
              '/api': 'http://127.0.0.1:3000',
            },
          }
        : {}),
    },
  };
});
