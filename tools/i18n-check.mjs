// Lists every text the app shows through t('…') and checks that src/app/i18n-hr.ts has a
// Croatian line for it (and no leftovers). Run after changing any wording: node tools/i18n-check.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (path.endsWith('.ts') && !path.endsWith('i18n-hr.ts')) files.push(path);
  }
})('src/app');

// Texts that reach t() through a variable instead of being written inside the call.
const keys = new Set([
  'Never', 'Daily', 'Weekly', 'Monthly', 'Home', 'Lists', 'Activity', 'You', 'Shopping', 'House', 'Chores',
  'Fruit and vegetables', 'Bakery', 'Dairy and eggs', 'Meat and fish', 'Pantry', 'Drinks', 'Frozen', 'Household', 'Personal care', 'Other',
  'That code does not work. Check it, or ask for a new one.',
  'Could not reach the server. Check your connection and try again.',
  'Can edit', 'Can add', 'Can only look',
]);
const call = /\bt\(\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/g;
for (const file of files) {
  for (const match of readFileSync(file, 'utf8').matchAll(call)) keys.add(new Function(`return ${match[1]}`)());
}

const source = readFileSync('src/app/i18n-hr.ts', 'utf8');
const entry = /^\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"):\s*\n?\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"),?$/gm;
const hr = new Map([...source.matchAll(entry)].map((m) => [new Function(`return ${m[1]}`)(), new Function(`return ${m[2]}`)()]));

const missing = [...keys].filter((key) => !hr.has(key));
const unused = [...hr.keys()].filter((key) => !keys.has(key));
const holes = [...hr].filter(([en, text]) => {
  const names = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  return names(en) !== names(text);
});
if (process.argv.includes('--list')) console.log(JSON.stringify([...keys].sort(), null, 0));
console.log(`${keys.size} texts, ${hr.size} translated`);
if (missing.length) console.log('Missing in Croatian:\n  ' + missing.join('\n  '));
if (unused.length) console.log('No longer used:\n  ' + unused.join('\n  '));
if (holes.length) console.log('Different {placeholders}:\n  ' + holes.map(([en]) => en).join('\n  '));
process.exit(missing.length || holes.length ? 1 : 0);
