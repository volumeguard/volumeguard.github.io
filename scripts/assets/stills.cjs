// Renders the cinematic postcard stills (scripts/assets/stills.ts) to static/img/scenes/*.webp.
// Usage: node scripts/assets/stills.cjs [outDir]   (needs ../volcon's Playwright, like the other asset scripts)
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const { chromium } = require(require.resolve('playwright', { paths: [process.env.VOLCON_DIR || path.join(__dirname, '../../../volcon')] }));

const out = process.argv[2] || path.join(__dirname, '../../static/img/scenes');
const SCENES = ['song', 'blast', 'whisper'];

(async () => {
  const bundle = await esbuild.build({ entryPoints: [path.join(__dirname, 'stills.ts')], bundle: true, format: 'esm', write: false, logLevel: 'error' });
  const js = bundle.outputFiles[0].text;
  const html = '<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><script type="module" src="/stills.js"></script>';
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/stills.js')) res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(js);
    else res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1152 } });
  page.on('pageerror', (error) => console.error('page error:', error.message));
  for (const scene of SCENES) {
    await page.goto(`http://localhost:${port}/?scene=${scene}`);
    const data = await page.waitForFunction(() => window.still, null, { timeout: 180000, polling: 500 }).then((h) => h.jsonValue());
    const file = path.join(out, `${scene}.webp`);
    fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
    console.log('wrote', file, fs.statSync(file).size, 'bytes');
  }
  await browser.close();
  server.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
