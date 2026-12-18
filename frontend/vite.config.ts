import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

function normalizeBase(base: string | undefined): string | undefined {
  if (!base) return undefined;
  let normalized = base.trim();
  if (!normalized) return undefined;
  if (!normalized.startsWith('/')) normalized = `/${normalized}`;
  normalized = normalized.replace(/^\/{2,}/, '/');
  if (!normalized.endsWith('/')) normalized = `${normalized}/`;
  normalized = normalized.replace(/\/{2,}$/, '/');
  return normalized;
}

/**
 * The landing page is a lazily loaded route, which would normally mean the
 * browser only discovers its code after the main bundle has run. Listing the
 * route's chunks (and their CSS) in index.html lets them download in parallel
 * with the main bundle instead.
 */
function preloadRoute(entrySuffix: string): Plugin {
  let base = '/';
  return {
    name: 'preload-route',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return [];

        const route = Object.values(bundle).find(
          (chunk) => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith(entrySuffix)
        );
        if (!route || route.type !== 'chunk') return [];

        const scripts = new Set<string>();
        const styles = new Set<string>();
        const visit = (fileName: string) => {
          if (scripts.has(fileName)) return;
          const chunk = bundle[fileName];
          if (!chunk || chunk.type !== 'chunk' || chunk.isEntry) return;
          scripts.add(fileName);
          chunk.viteMetadata?.importedCss.forEach((css) => styles.add(css));
          chunk.imports.forEach(visit);
        };
        visit(route.fileName);

        const tags: HtmlTagDescriptor[] = [];
        for (const file of scripts) {
          if (html.includes(file)) continue; // already preloaded by Vite
          tags.push({
            tag: 'link',
            attrs: { rel: 'modulepreload', crossorigin: true, href: `${base}${file}` },
            injectTo: 'head',
          });
        }
        for (const file of styles) {
          tags.push({
            tag: 'link',
            attrs: { rel: 'stylesheet', crossorigin: true, href: `${base}${file}` },
            injectTo: 'head',
          });
        }
        return tags;
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());
  const base = normalizeBase(env.VITE_BASE_PATH) ?? '/';

  return {
    base,
    plugins: [react(), preloadRoute('/src/pages/FullMapPage.tsx')],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          // Libraries change far less often than app code; keeping them in
          // their own files means a deploy does not invalidate them.
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/[\\/]node_modules[\\/](leaflet|react-leaflet|@react-leaflet)[\\/]/.test(id)) return 'leaflet';
            if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/.test(id)) {
              return 'react';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/api': {
          // Point at another backend with VITE_DEV_PROXY_TARGET (defaults to a local one).
          target: env.VITE_DEV_PROXY_TARGET || 'http://localhost:8000',
          changeOrigin: true,
        },
      },
    },
  };
});
