import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function repoVideosPlugin(): Plugin {
  const repoVideosDir = path.resolve(__dirname, '../videos');
  let outDir = 'dist';

  const registerVideoMiddleware = (
    middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void },
    basePath: string
  ) => {
    const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
    const prefix = `${normalizedBase}videos/`;

    middlewares.use((req, res, next) => {
      const reqPath = (req.url || '').split('?')[0];
      if (!reqPath.startsWith(prefix) && !reqPath.startsWith('/videos/')) {
        next();
        return;
      }

      const relName = path.basename(decodeURIComponent(reqPath));
      const filePath = path.join(repoVideosDir, relName);
      if (!filePath.startsWith(repoVideosDir) || !fs.existsSync(filePath)) {
        next();
        return;
      }

      const stat = fs.statSync(filePath);
      const range = req.headers?.range as string | undefined;
      res.setHeader('Content-Type', 'video/mp4');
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

  return {
    name: 'repo-videos-plugin',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      registerVideoMiddleware(server.middlewares, server.config.base);
    },
    configurePreviewServer(server) {
      registerVideoMiddleware(server.middlewares, server.config.base);
    },
    writeBundle() {
      if (!fs.existsSync(repoVideosDir)) return;
      const targetDir = path.resolve(__dirname, outDir, 'videos');
      fs.mkdirSync(targetDir, { recursive: true });
      for (const entry of fs.readdirSync(repoVideosDir)) {
        if (entry.toLowerCase().endsWith('.mp4')) {
          fs.copyFileSync(
            path.join(repoVideosDir, entry),
            path.join(targetDir, entry)
          );
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), repoVideosPlugin()],
  base: process.env.VITE_BASE_PATH || '/',
  server: {
    port: 5173,
    host: true,
  },
});
