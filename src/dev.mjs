// Local development server: node src/dev.mjs  (then open http://localhost:8787)
import { createServer } from 'node:http';
import { handle } from './app.js';

const port = Number(process.env.PORT || 8787);

createServer(async (req, res) => {
  try {
    const request = new Request(`http://${req.headers.host || `localhost:${port}`}${req.url}`, {
      method: req.method,
      headers: req.headers,
    });
    const response = await handle(request);
    const body = Buffer.from(await response.arrayBuffer());
    const headers = {};
    response.headers.forEach((value, key) => { headers[key] = value; });
    res.writeHead(response.status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(`Server error: ${error && error.message}`);
  }
}).listen(port, () => {
  console.log(`Security Checkup running at http://localhost:${port}`);
});
