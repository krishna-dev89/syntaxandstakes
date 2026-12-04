import { defineConfig, loadEnv } from 'vite';
import { fixtures } from './dev/fixtures';

export default defineConfig(({ mode, command }) => {
  const { API_TARGET } = loadEnv(mode, process.cwd(), '');
  return {
    plugins: command === 'serve' && !API_TARGET ? [fixtures()] : [],
    server: {
      proxy: API_TARGET ? {
        '/api': { target: API_TARGET },
        '/socket.io': { target: API_TARGET, ws: true },
      } : undefined,
    },
  };
});
