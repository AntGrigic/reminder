// Writes this build's number, and the address of the project's website, into
// src/app/build-info.ts before the app is built.
// Usage: BUILD=57 VERSION=1.0.57 node tools/ci/stamp.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const file = 'src/app/build-info.ts';
const build = Number(process.env.BUILD);
const version = process.env.VERSION ?? '';
if (!Number.isInteger(build) || build <= 0 || !/^[\w.-]+$/.test(version)) {
  console.error('stamp: set BUILD (a positive whole number) and VERSION (for example 1.0.57)');
  process.exit(1);
}

let source = readFileSync(file, 'utf8')
  .replace(/export const BUILD = \d+;/, `export const BUILD = ${build};`)
  .replace(/export const VERSION = '[^']*';/, `export const VERSION = '${version}';`);
if (!source.includes(`BUILD = ${build};`) || !source.includes(`VERSION = '${version}';`)) {
  console.error(`stamp: could not find the BUILD / VERSION lines in ${file}`);
  process.exit(1);
}

// The website (and the app's update files) live on the Firebase project's own Hosting address,
// which follows from the project id in google-services.json. Nothing to fill in by hand.
const services = 'android/app/google-services.json';
let site = '';
if (existsSync(services)) {
  const project = JSON.parse(readFileSync(services, 'utf8')).project_info?.project_id ?? '';
  if (/^[a-z0-9-]+$/.test(project)) site = `https://${project}.firebaseapp.com`;
}
if (site) {
  source = source.replace(/export const SITE = '[^']*';/, `export const SITE = '${site}';`);
  if (!source.includes(`SITE = '${site}';`)) {
    console.error(`stamp: could not find the SITE line in ${file}`);
    process.exit(1);
  }
} else {
  console.warn(`stamp: no project id found in ${services}; invite links and over-the-air updates are off in this build`);
}

writeFileSync(file, source);
console.log(`stamped build ${build} (${version})${site ? ` for ${site}` : ''}`);
