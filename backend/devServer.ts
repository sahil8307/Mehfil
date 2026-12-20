import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handler as scanHallHandler } from './handlers/scanHall.ts';
import { handler as parseGuestsHandler } from './handlers/parseGuests.ts';
import { handler as solveSeatingHandler } from './handlers/solveSeating.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (no extra dependency required)
function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (val && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 3001);

const CORS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function hasAwsCredentials(): boolean {
  return Boolean(
    (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) ||
      process.env.AWS_PROFILE
  );
}

const server = http.createServer(async (req, res) => {
  const method = req.method || 'GET';
  const url = (req.url || '/').split('?')[0];

  if (method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  if (method === 'GET' && url === '/api/health') {
    res.writeHead(200, CORS);
    res.end(
      JSON.stringify({
        ok: true,
        bedrockConfigured: hasAwsCredentials(),
        region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1',
        modelId: process.env.BEDROCK_MODEL_ID || 'amazon.nova-lite-v1:0',
      })
    );
    return;
  }

  if (method !== 'POST') {
    res.writeHead(404, CORS);
    res.end(JSON.stringify({ error: `Route not found: ${method} ${url}` }));
    return;
  }

  try {
    const body = await readBody(req);
    const event = { body, httpMethod: method, requestContext: { http: { method } } };

    let result: { statusCode: number; headers?: Record<string, string>; body: string };
    if (url === '/api/scan-hall') {
      result = await scanHallHandler(event);
    } else if (url === '/api/parse-guests') {
      result = await parseGuestsHandler(event);
    } else if (url === '/api/solve') {
      result = await solveSeatingHandler(event);
    } else {
      res.writeHead(404, CORS);
      res.end(JSON.stringify({ error: `Unknown endpoint: ${url}` }));
      return;
    }

    res.writeHead(result.statusCode, { ...CORS, ...(result.headers ?? {}) });
    res.end(result.body);
  } catch (err) {
    res.writeHead(500, CORS);
    res.end(JSON.stringify({ error: (err as Error).message }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `[shaadi-api] listening on http://127.0.0.1:${PORT} | bedrockConfigured=${hasAwsCredentials()}`
  );
});

