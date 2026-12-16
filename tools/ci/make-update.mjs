// Packs the built web app as an over-the-air update for the Android app and puts it inside the
// site folder, so it is published together with the website:
//   <site>/updates/bundle-<build>.zip   the files
//   <site>/updates/latest.json          what the app checks on start (see src/app/updater.ts)
// Usage (after `npm run build` and `npx cap sync`): node tools/ci/make-update.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const info = readFileSync('src/app/build-info.ts', 'utf8');
const read = (name, pattern) => {
  const match = info.match(pattern);
  if (!match) {
    console.error(`make-update: ${name} not found in src/app/build-info.ts`);
    process.exit(1);
  }
  return match[1];
};
const build = Number(read('BUILD', /export const BUILD = (\d+);/));
const version = read('VERSION', /export const VERSION = '([^']*)';/);
const native = Number(read('NATIVE_API', /export const NATIVE_API = (\d+);/));
const site = read('SITE', /export const SITE = '([^']*)';/);
if (build <= 0 || !site) {
  console.error('make-update: run tools/ci/stamp.mjs before building (it sets BUILD and SITE)');
  process.exit(1);
}

const dist = resolve('dist/reminder/browser');
const updates = join(dist, 'updates');
rmSync(updates, { recursive: true, force: true });

// index.html has to sit at the top level of the zip.
const zip = join(tmpdir(), `bundle-${build}.zip`);
rmSync(zip, { force: true });
execFileSync('zip', ['-q', '-r', '-X', zip, '.'], { cwd: dist, stdio: 'inherit' });
const checksum = createHash('sha256').update(readFileSync(zip)).digest('hex');

mkdirSync(updates, { recursive: true });
const name = `bundle-${build}.zip`;
renameSync(zip, join(updates, name));
const latest = { build, version, native, url: `${site}/updates/${name}`, checksum };
writeFileSync(join(updates, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');
console.log('update ready:', latest);
