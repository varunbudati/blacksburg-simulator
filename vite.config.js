import { defineConfig } from 'vite';

// Relative base, so the built site works from any sub-path such as /blacksburg-simulator/.
// three.js alone is about 500 kB; the real size budget is checked separately, so the default warning is raised.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 800 } });
