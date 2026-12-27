// Tiny zero-dependency dashboard server.
//   npm start   →   http://localhost:3000
// Serves public/index.html and the latest demo-output.json (if present).

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const PORT = process.env.PORT || 3000;
const indexHtml = new URL("../public/index.html", import.meta.url);
const demoOutput = new URL("../demo-output.json", import.meta.url);

const server = createServer(async (req, res) => {
  try {
    if (req.url === "/" || req.url === "/index.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(await readFile(indexHtml));
    } else if (req.url === "/demo-output.json") {
      try {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(await readFile(demoOutput));
      } catch {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "No demo yet — run: npm run demo" }));
      }
    } else {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not found");
    }
  } catch (err) {
    res.writeHead(500, { "content-type": "text/plain" });
    res.end(String(err));
  }
});

server.listen(PORT, () => {
  console.log(`ArisanOrbit dashboard: http://localhost:${PORT}`);
});
