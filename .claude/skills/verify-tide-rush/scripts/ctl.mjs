#!/usr/bin/env node
// Verification control for Tide Rush. Usage (from the repo root):
//   node .claude/skills/verify-tide-rush/scripts/ctl.mjs launch   start a private dev server on port 5199
//   node .claude/skills/verify-tide-rush/scripts/ctl.mjs doctor   read-only health check of that server
//   node .claude/skills/verify-tide-rush/scripts/ctl.mjs stop     stop only the server this script started
// The server is Vite in dev mode (so the dev cheats work) plus one extra route,
// POST /__verify/evidence?name=<feature>/<file>, that writes the body to verify-artifacts/.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const PORT = Number(process.env.TIDE_VERIFY_PORT || 5199);
const RUN_DIR = path.join(ROOT, '.verify-run');
const PID_FILE = path.join(RUN_DIR, `server-${PORT}.json`);
const LOG_FILE = path.join(RUN_DIR, `server-${PORT}.log`);
const EVIDENCE = path.join(ROOT, 'verify-artifacts');
const URL_ = `http://127.0.0.1:${PORT}/`;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const readPid = () => { try { return JSON.parse(fs.readFileSync(PID_FILE, 'utf8')); } catch { return null; } };

async function serve() {
  const { createServer } = await import('vite');
  const evidencePlugin = {
    name: 'verify-evidence',
    configureServer(server) {
      server.middlewares.use('/__verify/evidence', (req, res) => {
        const name = new URL(req.url, 'http://x').searchParams.get('name') || '';
        if (req.method !== 'POST' || !/^[\w-]+\/[\w.-]+$/.test(name)) { res.statusCode = 400; return res.end('bad request'); }
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          let buf = Buffer.concat(chunks);
          const PREFIX = 'data:image/png;base64,';
          if (name.endsWith('.png') && buf.toString('latin1', 0, PREFIX.length) === PREFIX) {
            buf = Buffer.from(buf.toString('latin1', PREFIX.length), 'base64');
          }
          const out = path.join(EVIDENCE, name);
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.writeFileSync(out, buf);
          res.end(JSON.stringify({ ok: true, path: out, bytes: buf.length }));
        });
      });
      server.middlewares.use('/__verify/driver.js', (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Cache-Control', 'no-store');
        res.end(fs.readFileSync(path.join(HERE, 'driver.js')));
      });
      server.middlewares.use('/__verify/ping', (_req, res) => res.end(JSON.stringify({ verify: true, pid: process.pid })));
    },
  };
  const server = await createServer({
    root: ROOT, configFile: false, mode: 'development', logLevel: 'info',
    server: { port: PORT, strictPort: true, host: '127.0.0.1' },
    plugins: [evidencePlugin],
  });
  await server.listen();
  console.log(`TIDE_VERIFY_READY ${URL_}`);
}

async function waitReady(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const html = await (await fetch(URL_)).text();
      const ping = await (await fetch(URL_ + '__verify/ping')).json();
      if (html.includes('<title>Tide Rush</title>') && ping.verify) return ping;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

async function launch() {
  const cur = readPid();
  if (cur && alive(cur.pid)) { console.log(`already running pid=${cur.pid} ${URL_}`); return; }
  fs.mkdirSync(RUN_DIR, { recursive: true });
  const log = fs.openSync(LOG_FILE, 'w');
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], {
    cwd: ROOT, detached: true, stdio: ['ignore', log, log], windowsHide: true,
  });
  child.unref();
  fs.writeFileSync(PID_FILE, JSON.stringify({ pid: child.pid, port: PORT, started: new Date().toISOString() }));
  const ping = await waitReady(30000);
  if (!ping) { console.error(`FAILED to become ready; see ${LOG_FILE}`); process.exit(1); }
  console.log(`READY ${URL_} pid=${child.pid} evidence=${EVIDENCE}`);
}

async function doctor() {
  const cur = readPid();
  const report = { url: URL_, pidFile: PID_FILE, pid: cur?.pid ?? null, pidAlive: !!(cur && alive(cur.pid)) };
  try {
    report.ping = await (await fetch(URL_ + '__verify/ping')).json();
    report.ownedByUs = report.ping.pid === cur?.pid;
    const html = await (await fetch(URL_)).text();
    report.title = /<title>(.*?)<\/title>/.exec(html)?.[1];
    report.devMode = html.includes('/@vite/client');
    const main = await fetch(URL_ + 'src/main.js');
    report.mainJs = main.status;
  } catch (e) { report.error = String(e.message || e); }
  report.healthy = !!(report.pidAlive && report.ownedByUs && report.title === 'Tide Rush' && report.devMode && report.mainJs === 200);
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.healthy ? 0 : 1;
}

function stop() {
  const cur = readPid();
  if (!cur) { console.log('nothing to stop (no pid file)'); return; }
  if (alive(cur.pid)) {
    if (process.platform === 'win32') execSync(`taskkill /PID ${cur.pid} /T /F`, { stdio: 'ignore' });
    else process.kill(-cur.pid, 'SIGTERM');
  }
  fs.rmSync(PID_FILE, { force: true });
  console.log(`stopped pid=${cur.pid}; evidence kept in ${EVIDENCE}`);
}

const cmd = process.argv[2];
if (cmd === 'serve') await serve();
else if (cmd === 'launch') await launch();
else if (cmd === 'doctor') await doctor();
else if (cmd === 'stop') stop();
else { console.error('usage: ctl.mjs launch|doctor|stop'); process.exit(2); }
