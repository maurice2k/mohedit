import { svelte } from '@sveltejs/vite-plugin-svelte';
export default { plugins: [svelte()], worker: { format: 'es' as const }, build: { target: 'es2022', chunkSizeWarningLimit: 4000, rollupOptions: { input: ['index.html', 'shot.html'] } } };
