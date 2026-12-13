import { defineConfig } from 'vite';

// The production packaging script copies only the reviewed public assets.
export default defineConfig({ build: { copyPublicDir: false } });
