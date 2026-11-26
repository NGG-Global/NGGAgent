import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

// Anything prefixed VITE_ is compiled into public JavaScript. Refuse names that suggest a secret.
const SECRET_LIKE = /(SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|TOKEN|API_KEY)/i;

export default defineConfig(({ mode }) => {
  const clientEnv = loadEnv(mode, repoRoot, 'VITE_');
  const suspicious = Object.keys(clientEnv).filter((name) => SECRET_LIKE.test(name));
  if (suspicious.length > 0) {
    throw new Error(
      `Refusing to start: these VITE_ variables look like secrets and would be exposed to browsers: ${suspicious.join(', ')}`,
    );
  }

  const apiTarget = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8787';
  const proxy = { '/api': { target: apiTarget, changeOrigin: false } };

  return {
    envDir: repoRoot,
    plugins: [react(), tailwindcss()],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, strictPort: true, proxy },
    build: { target: 'es2022', sourcemap: 'hidden' },
  };
});
