#!/usr/bin/env node
// Publishes the committed source to a Hugging Face Docker Space (demo hosting).
//
//   node space/deploy.mjs [--space NAME] [--set-database]
//
// You type the Hugging Face write token and, on first deploy, the Neon connection string at
// hidden prompts. Neither is written to disk or passed on a command line. The generated
// token-encryption key and first-owner setup token are kept in ~/.aiccountants/<space>.json
// (outside the repository) so later deploys reuse them instead of rotating them.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, rmSync, chmodSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = 'https://huggingface.co/api';
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const spaceName = option('--space', 'aiccountants');
if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(spaceName)) throw new Error('Invalid --space name.');
const stateDir = path.join(homedir(), '.aiccountants');
const statePath = path.join(stateDir, `${spaceName}.json`);

// space/deploy.ps1 collects both values with PowerShell's masked Read-Host and hands them over
// in these process-only environment variables; they are removed after the first read.
function fromEnvironment(name) { const value = process.env[name]; delete process.env[name]; return value?.trim() || ''; }

function askHidden(question) {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) throw new Error('Run this in an interactive terminal so the prompts stay hidden.');
    stdout.write(question);
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stdout.write('\n');
          // Terminals wrap pastes in bracketed-paste markers (ESC[200~ ... ESC[201~); drop
          // those and any other escape sequences or control characters.
          resolve(value.replace(/\u001b\[[0-9;]*[~A-Za-z]/g, '').replace(/[\u0000-\u001f\u007f]/g, '').trim()); return;
        }
        if (ch === '\u0003') { stdin.setRawMode(false); stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') { value = value.slice(0, -1); continue; }
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function hf(token, method, url, body) {
  const response = await fetch(url.startsWith('http') ? url : api + url, {
    method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json; try { json = text ? JSON.parse(text) : {}; } catch { json = { error: text.slice(0, 200) }; }
  return { status: response.status, ok: response.ok, json };
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', ...options });
  if (result.status !== 0) throw new Error(`${command} ${commandArgs[0]} failed: ${(result.stderr || result.stdout || '').trim().split('\n').slice(-3).join(' ')}`);
  return result.stdout;
}

const spaceCard = (id) => `---
title: AIccountants
emoji: 📊
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
short_description: AI accounting team review dashboard (demo)
---

# AIccountants (demo)

Synthetic demo data only. Open the app directly at its own address (the embedded
view on huggingface.co is blocked by the app's anti-framing policy).

Source: https://github.com/baisylvester/aiccountants. Space: ${id}.
`;

async function main() {
  if (run('git', ['-C', root, 'status', '--porcelain', '--', 'space', 'Dockerfile', 'package.json', 'server', 'worker', 'app', 'db']).trim())
    console.warn('Note: uncommitted changes are not deployed. Only the committed HEAD is published.');

  const token = fromEnvironment('AICC_HF_TOKEN') || await askHidden('Hugging Face write token (input hidden): ');
  if (!/^hf_[A-Za-z0-9]{20,}$/.test(token)) throw new Error(`That does not look like a Hugging Face token: got ${token.length} characters, ${token.startsWith('hf_') ? 'starting with hf_' : 'not starting with hf_'}. Copy it with the token's Copy button.`);
  const who = await hf(token, 'GET', '/whoami-v2');
  if (!who.ok) throw new Error('Hugging Face rejected the token.');
  const role = who.json.auth?.accessToken?.role;
  if (role && role === 'read') throw new Error('This token is read-only. Create one with write access.');
  const id = `${who.json.name}/${spaceName}`;
  console.log(`Signed in to Hugging Face as ${who.json.name}. Space: ${id}`);

  const created = await hf(token, 'POST', '/repos/create', { name: spaceName, type: 'space', sdk: 'docker', private: false });
  if (created.ok) console.log('Created the Space.');
  else if (created.status === 409) console.log('The Space already exists; updating it.');
  else throw new Error(`Could not create the Space: ${created.json.error || created.status}`);

  mkdirSync(stateDir, { recursive: true });
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
  state.space = id;
  state.TOKEN_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
  state.APP_SETUP_TOKEN ??= randomBytes(32).toString('base64url');
  writeFileSync(statePath, JSON.stringify(state, null, 2), { mode: 0o600 });
  try { chmodSync(statePath, 0o600); } catch { /* best effort on Windows */ }

  const info = await hf(token, 'GET', `/spaces/${id}`);
  const host = (info.json.host || `https://${id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.hf.space`).replace(/\/$/, '');

  const secrets = [['TOKEN_ENCRYPTION_KEY', state.TOKEN_ENCRYPTION_KEY], ['APP_SETUP_TOKEN', state.APP_SETUP_TOKEN]];
  if (!state.databaseSet || args.includes('--set-database')) {
    const database = fromEnvironment('AICC_NEON_URL') || await askHidden('Neon connection string (input hidden): ');
    if (!/^postgres(ql)?:\/\/[^\s]+@[^\s/]+\/[^\s]+$/.test(database)) throw new Error('That is not a postgresql:// connection string.');
    secrets.push(['DATABASE_URL', /[?&]sslmode=/.test(database) ? database : `${database}${database.includes('?') ? '&' : '?'}sslmode=require`]);
  }
  for (const [key, value] of secrets) {
    const result = await hf(token, 'POST', `/spaces/${id}/secrets`, { key, value });
    if (!result.ok) throw new Error(`Could not set the ${key} secret: ${result.json.error || result.status}`);
  }
  if (secrets.some(([key]) => key === 'DATABASE_URL')) { state.databaseSet = true; writeFileSync(statePath, JSON.stringify(state, null, 2), { mode: 0o600 }); }
  for (const [key, value] of [['APP_URL', host], ['RUNNER_MODE', 'demo']]) {
    const result = await hf(token, 'POST', `/spaces/${id}/variables`, { key, value });
    if (!result.ok) throw new Error(`Could not set the ${key} variable: ${result.json.error || result.status}`);
  }
  console.log('Stored the Space secrets and settings. No values were printed.');

  // Publish only tracked files from HEAD, plus the Space card and Dockerfile.
  const work = mkdtempSync(path.join(tmpdir(), 'aicc-space-'));
  try {
    const tar = path.join(work, 'source.tar'); const tree = path.join(work, 'tree');
    mkdirSync(tree);
    run('git', ['-C', root, 'archive', '--format=tar', '-o', tar, 'HEAD']);
    run('tar', ['-xf', tar, '-C', tree]);
    rmSync(tar);
    copyFileSync(path.join(tree, 'space', 'Dockerfile'), path.join(tree, 'Dockerfile'));
    writeFileSync(path.join(tree, 'README.md'), spaceCard(id));
    const commit = run('git', ['-C', root, 'rev-parse', '--short', 'HEAD']).trim();
    const git = (...a) => run('git', ['-C', tree, ...a], {
      env: {
        ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '2',
        // The token goes in a header from the environment, never on the command line or in .git/config.
        GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${who.json.name}:${token}`).toString('base64')}`,
        GIT_CONFIG_KEY_1: 'credential.helper', GIT_CONFIG_VALUE_1: '',
      },
    });
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('-c', 'user.name=AIccountants deploy', '-c', 'user.email=deploy@aiccountants.invalid', 'commit', '-q', '-m', `Deploy ${commit}`);
    git('push', '-q', '--force', `https://huggingface.co/spaces/${id}`, 'main');
    console.log(`Pushed source ${commit} to the Space. Hugging Face is building it now (about 5-10 minutes).`);
  } finally { rmSync(work, { recursive: true, force: true }); }

  let stage = '';
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 10000));
    const runtime = await hf(token, 'GET', `/spaces/${id}/runtime`);
    const next = runtime.json.stage || 'UNKNOWN';
    if (next !== stage) { stage = next; console.log(`Space status: ${stage}`); }
    if (stage === 'RUNNING') break;
    if (/ERROR/.test(stage)) throw new Error(`The Space stopped with ${stage}. Open https://huggingface.co/spaces/${id} and check the Logs tab.`);
  }
  if (stage !== 'RUNNING') throw new Error(`Still not running after 20 minutes. Check https://huggingface.co/spaces/${id}.`);

  for (let i = 0; i < 30; i++) {
    try {
      const ready = await (await fetch(`${host}/api/ready`, { signal: AbortSignal.timeout(10000) })).json();
      if (ready.ready) {
        console.log(`\nLive: ${host}/signup`);
        console.log(`First-owner setup token (shown only in this terminal): ${state.APP_SETUP_TOKEN}`);
        console.log(`It is also saved in ${statePath}.`);
        return;
      }
    } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 10000));
  }
  throw new Error(`The Space is running but ${host}/api/ready is not ready. Check the Logs tab.`);
}

main().catch((error) => { console.error(`\nDeploy stopped: ${error.message}`); process.exitCode = 1; });
