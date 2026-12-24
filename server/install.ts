/** Installed versions side by side: install, update, go back. An update never touches maps or settings, which live elsewhere. */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { app, here, newer } from './setup.ts';

const win = process.platform === 'win32';
/** versions/<version>/ holds this program, if it was installed. */
export const home = app && basename(dirname(here)) === 'versions' ? dirname(dirname(here)) : '';
const read = (n: string) => { try { return readFileSync(join(home, n), 'utf8').trim(); } catch { return ''; } }, write = (n: string, v: string) => { const f = join(home, n); writeFileSync(f + '.tmp', v + '\r\n'); renameSync(f + '.tmp', f); };
export const current = () => read('current'), previous = () => read('previous');
export const assetName = (platform: string = process.platform, arch: string = process.arch) => platform === 'win32' ? 'mohedit-win-x64.zip' : platform === 'darwin' ? `mohedit-mac-${arch === 'arm64' ? 'arm64' : 'x64'}.tar.gz` : '';
/** The checksum of one file in a SHA256SUMS list. */
export function sumOf(list: string, name: string): string { for (const l of list.split(/\r?\n/)) { const m = /^([0-9a-f]{64}) [ *](.+)$/i.exec(l); if (m && m[2] === name) return m[1].toLowerCase(); } return ''; }
const okVersion = (v: string) => /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(v);

/** Makes a version the one that starts, and writes the small starter that never changes. */
export function use(v: string) {
  if (!home || !okVersion(v) || !existsSync(join(home, 'versions', v, 'app.json'))) throw new Error(`Version ${v} is not installed.`); const old = current(); if (old !== v) { if (old) write('previous', old); write('current', v); } mkdirSync(join(home, 'bin'), { recursive: true });
  const f = join(home, 'bin', win ? 'mohedit.cmd' : 'mohedit'); if (existsSync(f)) return; /* cmd reads a running file line by line, so it must stay as it is */
  if (win) writeFileSync(f, ['@echo off', 'setlocal', 'set /p V=<"%~dp0..\\current"', '"%~dp0..\\versions\\%V%\\node.exe" --disable-warning=ExperimentalWarning "%~dp0..\\versions\\%V%\\bin\\mohedit.ts" %*', ''].join('\r\n'));
  else { writeFileSync(f, `#!/bin/sh\nD="$(cd "$(dirname "$0")/.." && pwd)"\nV="$(tr -d '\\r\\n' < "$D/current")"\nexec "$D/versions/$V/node" --disable-warning=ExperimentalWarning "$D/versions/$V/bin/mohedit.ts" "$@"\n`); chmodSync(f, 0o755); }
}
/** Keeps the version in use and the one before it. */
function tidy() { const keep = new Set([current(), previous(), app!.version]); for (const v of readdirSync(join(home, 'versions'))) if (okVersion(v) && !keep.has(v)) try { rmSync(join(home, 'versions', v), { recursive: true, force: true }); } catch { /* still in use, next time */ } }
export async function update(say: (s: string) => void): Promise<void> {
  if (!home) throw new Error('This is not an installed release. In a checkout, use "git pull" and "npm install".'); if (!app!.repo) throw new Error('This release does not know where it came from.');
  const head = { 'user-agent': 'mohedit' }, feed = process.env.MOHEDIT_FEED || 'https://api.github.com', r = await fetch(`${feed}/repos/${app!.repo}/releases/latest`, { headers: { ...head, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(r.status === 404 ? 'No release was found.' : `GitHub answered ${r.status}. Try again later.`);
  const rel = await r.json() as { tag_name: string; assets: { name: string; browser_download_url: string }[] }, v = rel.tag_name.replace(/^v/, ''); if (!okVersion(v)) throw new Error('The newest release has an odd version number.'); if (!newer(v, current() || app!.version)) return say(`Version ${current() || app!.version} is the newest.`);
  const dir = join(home, 'versions', v), name = assetName(), get = async (n: string) => { const a = rel.assets.find(x => x.name === n); if (!a) throw new Error(`Release ${v} has no ${n}.`); const q = await fetch(a.browser_download_url, { headers: head, signal: AbortSignal.timeout(600000) }); if (!q.ok) throw new Error(`Download failed (${q.status}).`); return Buffer.from(await q.arrayBuffer()); };
  if (!existsSync(join(dir, 'app.json'))) {
    say(`Downloading ${v} ...`); const want = sumOf((await get('SHA256SUMS')).toString('utf8'), name), b = await get(name); if (!want || createHash('sha256').update(b).digest('hex') !== want) throw new Error('The download is damaged. Nothing was changed.');
    const tmp = mkdtempSync(join(home, 'new-')); try {
      const f = join(tmp, name), out = join(tmp, 'x'); writeFileSync(f, b); mkdirSync(out); execFileSync(win ? join(process.env.SystemRoot || 'C:\\Windows', 'System32\\tar.exe') : '/usr/bin/tar', ['-xf', f, '-C', out], { stdio: 'pipe', windowsHide: true });
      const got = execFileSync(join(out, 'mohedit', win ? 'node.exe' : 'node'), ['--disable-warning=ExperimentalWarning', join(out, 'mohedit/bin/mohedit.ts'), 'version'], { encoding: 'utf8', windowsHide: true }).trim(); if (got !== v) throw new Error(`The new version does not start properly (${got || 'no answer'}). Nothing was changed.`);
      rmSync(dir, { recursive: true, force: true }); renameSync(join(out, 'mohedit'), dir);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  use(v); tidy(); say(`Version ${v} is installed. It is used from the next start. "mohedit rollback" goes back.`);
}
export function rollback(say: (s: string) => void) { if (!home) throw new Error('This is not an installed release.'); const p = previous(); if (!p) throw new Error('There is no earlier version.'); use(p); say(`Version ${p} is used from the next start.`); }
