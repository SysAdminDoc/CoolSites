'use strict';

// Finds and starts the headless Chrome that the maintenance scripts drive. The
// favicon re-encoder and the thumbnail generator both need one, and neither can
// reach for a browser library: lint fails the build if package.json declares a
// dependency of any kind.

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const CHROME_START_TIMEOUT_MS = 20000;

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  const executable = candidates.find(candidate => fs.existsSync(candidate));
  if (!executable) throw new Error('Chrome or Edge was not found; set CHROME_PATH');
  return executable;
}

// `args` is appended to the handful every caller needs. `profilePrefix` names
// the throwaway profile so a leftover one in the temp directory says which
// script left it.
async function startChrome({ args = [], profilePrefix = 'coolsites-chrome-' } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), profilePrefix));
  const child = spawn(findChrome(), [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    ...args,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let output = '';
  const append = chunk => { output += String(chunk); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);

  const started = Date.now();
  while (Date.now() - started < CHROME_START_TIMEOUT_MS) {
    const match = /ws:\/\/[^\s]+/.exec(output);
    if (match) return { child, profile, webSocketUrl: match[0] };
    if (child.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  // Reached only when Chrome never announced itself. The caller's finally block
  // does not exist yet at this point, so the profile this function made is this
  // function's to clean up.
  child.kill();
  removeProfile(profile);
  throw new Error(`Chrome did not report a debugging endpoint:\n${output}`);
}

// Chrome holds the profile directory briefly after exit on Windows, so this
// retries rather than reporting a failure nobody can act on.
function removeProfile(profile) {
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  } catch { /* a leftover temp profile is not worth failing a run over */ }
}

// A CDP client over the browser's own endpoint: commands by id, events by
// session. Node 22 ships a global WebSocket, so this needs nothing installed.
async function connectBrowser(url) {
  if (typeof WebSocket !== 'function') throw new Error('Node 22.17+ with WebSocket support is required');
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();
  const closed = new Error('the browser connection closed');

  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data));
    if (message.id) {
      const waiting = pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      if (message.error) waiting.reject(new Error(message.error.message));
      else waiting.resolve(message.result);
      return;
    }
    for (const listener of listeners) listener(message);
  });
  // A crashed browser otherwise leaves every caller waiting on an answer that
  // is never going to arrive.
  socket.addEventListener('close', () => {
    for (const waiting of pending.values()) waiting.reject(closed);
    pending.clear();
  });

  return {
    send(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        if (socket.readyState !== WebSocket.OPEN) { reject(closed); return; }
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    },
    // Returns the function that removes the listener again.
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => socket.close()
  };
}

module.exports = { findChrome, startChrome, removeProfile, connectBrowser };
