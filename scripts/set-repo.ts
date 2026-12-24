/** node scripts/set-repo.ts owner/name: writes the address of the repo into the installers and the README. */
import { readFileSync, writeFileSync } from 'node:fs';
const to = process.argv[2] || ''; if (!/^[\w.-]+\/[\w.-]+$/.test(to)) throw new Error('Usage: node scripts/set-repo.ts owner/name');
for (const f of ['install.ps1', 'install.sh', 'README.md']) { const u = new URL('../' + f, import.meta.url); writeFileSync(u, readFileSync(u, 'utf8').replaceAll('OWNER/REPO', to)); }
