// Serves the repository for the demo and the tests: node demo/serve.mjs [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

export const serve = (port) =>
  new Promise((ready) => {
    const server = createServer(async (request, response) => {
      const path = normalize(decodeURIComponent(new URL(request.url, "http://localhost").pathname));
      try {
        const body = await readFile(join(root, path.endsWith("/") ? `${path}index.html` : path));
        response.writeHead(200, { "Content-Type": types[extname(path) || ".html"] ?? "application/octet-stream", "Cache-Control": "no-store" }).end(body);
      } catch {
        response.writeHead(404).end("Not found");
      }
    }).listen(port, "127.0.0.1", () => ready(server));
  });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve(Number(process.argv[2]) || 4173);
  console.log(`http://localhost:${server.address().port}/demo/`);
}
