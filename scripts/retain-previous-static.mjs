import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const inventory = '.isa-static-current.json';

export function isStaticPath(path) {
  return typeof path === 'string' && path.startsWith('_next/static/') &&
    !path.includes('\\') && !path.split('/').some(part => !part || part === '.' || part === '..');
}

function listFiles(root, folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return listFiles(root, path);
    return entry.isFile() ? [relative(root, path).split(sep).join('/')] : [];
  });
}

export function retainPreviousStatic(out, previousRef) {
  const root = resolve(out);
  const current = listFiles(root, join(root, '_next/static')).filter(isStaticPath).sort();
  // Save the *new build only* inventory before copying previous generation assets.
  // It prevents accumulating every release indefinitely.
  writeFileSync(join(root, inventory), JSON.stringify(current, null, 2) + '\n');

  if (!previousRef) return { current: current.length, retained: 0 };
  const git = args => execFileSync('git', args, { maxBuffer: 64 * 1024 * 1024 });
  const all = git(['ls-tree', '-r', '-z', '--name-only', previousRef, '--', '_next/static'])
    .toString().split('\0').filter(isStaticPath);
  let candidates = all;
  const previousHasInventory = git(['ls-tree', '--name-only', previousRef, '--', inventory]).toString().trim() === inventory;
  if (previousHasInventory) {
    const recorded = JSON.parse(git(['show', previousRef + ':' + inventory]).toString());
    if (!Array.isArray(recorded) || !recorded.every(isStaticPath)) throw new Error('Invalid previous static inventory');
    const available = new Set(all);
    if (recorded.some(path => !available.has(path))) throw new Error('Previous static inventory is incomplete');
    candidates = recorded;
  }
  let retained = 0;
  for (const path of candidates) {
    const target = resolve(root, path);
    if (!target.startsWith(root + sep)) throw new Error('Asset path escapes export root');
    if (existsSync(target)) continue; // the current build wins
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, git(['show', previousRef + ':' + path]));
    retained++;
  }
  return { current: current.length, retained };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(retainPreviousStatic(process.argv[2] || 'out', process.argv[3]));
}
