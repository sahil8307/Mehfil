import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outRoot = path.join(__dirname, '.dist-zips');
fs.rmSync(outRoot, { recursive: true, force: true });
fs.mkdirSync(outRoot, { recursive: true });

const handlers = [
  { name: 'scanHall', entry: path.join(__dirname, 'handlers', 'scanHall.ts') },
  { name: 'parseGuests', entry: path.join(__dirname, 'handlers', 'parseGuests.ts') },
  { name: 'solveSeating', entry: path.join(__dirname, 'handlers', 'solveSeating.ts') },
];

for (const h of handlers) {
  const stageDir = path.join(outRoot, h.name);
  fs.mkdirSync(stageDir, { recursive: true });
  const outFile = path.join(stageDir, 'index.js');

  await esbuild.build({
    entryPoints: [h.entry],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    minify: true,
    outfile: outFile,
  });

  const zipPath = path.join(outRoot, `${h.name}.zip`);
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Compress-Archive -LiteralPath '${outFile}' -DestinationPath '${zipPath}' -Force`,
    ],
    { stdio: 'inherit' }
  );

  const kb = (fs.statSync(zipPath).size / 1024).toFixed(1);
  console.log(`Bundled ${h.name}.zip (${kb} KB)`);
}
