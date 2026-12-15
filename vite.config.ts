import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function requireProductionSupabaseEnv(url: string, publishableKey: string): Plugin {
  return {
    name: 'besidemall-require-prod-env',
    apply: 'build',
    buildStart() {
      if (process.env.ALLOW_UNCONFIGURED_BUILD === 'true') {
        return;
      }
      const cleanUrl = url.trim();
      const cleanKey = publishableKey.trim();
      const missingOrPlaceholder =
        !cleanUrl ||
        !cleanKey ||
        cleanUrl.includes('YOUR_PROJECT_REF') ||
        cleanKey.includes('YOUR_KEY_HERE');

      if (missingOrPlaceholder) {
        throw new Error(
          '[BesideMall Security Gate] Production build aborted: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be configured with real values.'
        );
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const supabaseUrl = env.VITE_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '';
  const supabaseKey =
    env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '';

  return {
    plugins: [react(), requireProductionSupabaseEnv(supabaseUrl, supabaseKey)],
    css: {
      postcss: './postcss.config.js',
    },
    server: {
      port: 3000,
      open: false,
    },
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'supabase-vendor': ['@supabase/supabase-js'],
            'query-vendor': ['@tanstack/react-query'],
            'validation-vendor': ['zod'],
            'icons-vendor': ['lucide-react'],
          },
        },
      },
    },
  };
});
