import fs from 'fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {transformSync} from 'esbuild';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

function maplibreWorkerEs2020Plugin(): Plugin {
  const virtualId = 'virtual:maplibre-worker-es2020';
  const resolvedVirtualId = `\0${virtualId}`;
  return {
    name: 'maplibre-worker-es2020',
    resolveId(id) {
      if (id === virtualId) return resolvedVirtualId;
    },
    load(id) {
      if (id !== resolvedVirtualId) return;
      const workerPath = path.resolve(
        __dirname,
        'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'
      );
      const raw = fs.readFileSync(workerPath, 'utf8');
      const stripped = raw.replace(/\bexport\s*\{[^}]*\}\s*;?\s*(\/\/#[^\n]*)?$/m, '');
      const compiled = transformSync(stripped, {
        loader: 'js',
        target: 'es2020',
        minify: true,
      });
      return `export default ${JSON.stringify(compiled.code)};`;
    },
  };
}

export default defineConfig(() => {
  const isCapacitorBuild = process.env.BUILD_TARGET === 'capacitor';
  return {
    base: isCapacitorBuild ? './' : '/',
    plugins: [react(), tailwindcss(), maplibreWorkerEs2020Plugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom'],
    },
    esbuild: {
      target: 'es2020',
    },
    optimizeDeps: {
      entries: ['index.html'],
      exclude: ['pg'],
      esbuildOptions: {
        target: 'es2020',
      },
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react-router-dom',
        'motion',
        'motion/react',
        'lucide-react',
        'maplibre-gl',
        '@capawesome/capacitor-maplibre',
        '@capacitor/core',
        '@capacitor/local-notifications',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'adhan',
        'localforage',
        'moment-hijri',
        'd3',
        'react-markdown',
        'remark-gfm',
      ],
    },
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-firebase': ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/storage'],
            'vendor-motion': ['motion'],
            'vendor-icons': ['lucide-react'],
            'vendor-maps': ['maplibre-gl', '@capawesome/capacitor-maplibre'],
            'vendor-charts': ['d3'],
            'vendor-capacitor': ['@capacitor/core', '@capacitor/local-notifications'],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify - file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
