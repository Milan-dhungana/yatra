import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['maplibre-gl'] },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('@react-three/rapier') || id.includes('@dimforge/rapier')) return 'physics';
          if (id.includes('@react-three/drei') || id.includes('camera-controls')) return 'three-helpers';
          if (id.includes('/react/') || id.includes('react-dom') || id.includes('scheduler')) return 'react-vendor';
          if (id.includes('@react-three/fiber') || id.includes('/three/')) return 'three-runtime';
        },
      },
    },
  },
});
