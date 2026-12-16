import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const ORT_RUNTIME_FILES = [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
];

function staticAssetsPlugin(): Plugin {
  const repoVideosDir = path.resolve(__dirname, '../videos');
  const repoModelsDir = path.resolve(__dirname, '../models');
  const ortDistDir = path.resolve(__dirname, 'node_modules/onnxruntime-web/dist');
  let outDir = 'dist';

  const mimeForFile = (name: string): string => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.mp4')) return 'video/mp4';
    if (lower.endsWith('.wasm')) return 'application/wasm';
    if (lower.endsWith('.mjs') || lower.endsWith('.js')) return 'application/javascript';
    if (lower.endsWith('.onnx')) return 'application/octet-stream';
    return 'application/octet-stream';
  };

  const serveDirectory = (
    middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void },
    basePath: string,
    subRoute: string,
    sourceDir: string
  ) => {
    const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
    const prefixed = `${normalizedBase}${subRoute}/`;
    const rootRoute = `/${subRoute}/`;

    middlewares.use((req, res, next) => {
      const reqPath = (req.url || '').split('?')[0];
      if (!reqPath.startsWith(prefixed) && !reqPath.startsWith(rootRoute)) {
        next();
        return;
      }

      const relName = path.basename(decodeURIComponent(reqPath));
      const filePath = path.join(sourceDir, relName);
      if (!filePath.startsWith(sourceDir) || !fs.existsSync(filePath)) {
        next();
        return;
      }

      const stat = fs.statSync(filePath);
      const range = req.headers?.range as string | undefined;
      res.setHeader('Content-Type', mimeForFile(relName));
      res.setHeader('Accept-Ranges', 'bytes');

      if (range) {
        const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
        const start = parseInt(startStr, 10);
        const end = endStr ? parseInt(endStr, 10) : stat.size - 1;
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', end - start + 1);
        fs.createReadStream(filePath, { start, end }).pipe(res);
      } else {
        res.statusCode = 200;
        res.setHeader('Content-Length', stat.size);
        fs.createReadStream(filePath).pipe(res);
      }
    });
  };

  const copyMatching = (srcDir: string, destDir: string, predicate: (name: string) => boolean) => {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir)) {
      if (predicate(entry)) {
        fs.copyFileSync(path.join(srcDir, entry), path.join(destDir, entry));
      }
    }
  };

  return {
    name: 'its-static-assets-plugin',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      serveDirectory(server.middlewares, server.config.base, 'videos', repoVideosDir);
      serveDirectory(server.middlewares, server.config.base, 'models', repoModelsDir);
      serveDirectory(server.middlewares, server.config.base, 'ort', ortDistDir);
    },
    configurePreviewServer(server) {
      serveDirectory(server.middlewares, server.config.base, 'videos', repoVideosDir);
      serveDirectory(server.middlewares, server.config.base, 'models', repoModelsDir);
      serveDirectory(server.middlewares, server.config.base, 'ort', ortDistDir);
    },
    writeBundle() {
      const distRoot = path.resolve(__dirname, outDir);
      copyMatching(repoVideosDir, path.join(distRoot, 'videos'), (f) =>
        f.toLowerCase().endsWith('.mp4')
      );
      copyMatching(repoModelsDir, path.join(distRoot, 'models'), (f) =>
        f.toLowerCase().endsWith('.onnx')
      );
      copyMatching(ortDistDir, path.join(distRoot, 'ort'), (f) =>
        ORT_RUNTIME_FILES.includes(f)
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), staticAssetsPlugin()],
  base: process.env.VITE_BASE_PATH || '/',
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  server: {
    port: 5173,
    host: true,
  },
});
