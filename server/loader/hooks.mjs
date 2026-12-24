/**
 * tsc leaves import paths as they were written. Two kinds need help at run time:
 *   - the `@shared/*` alias          -> dist/shared/*.js
 *   - relative imports with no ".js" -> the file next to them in dist/
 * Only files inside dist/ are touched; packages resolve as usual.
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const distRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const sharedRoot = path.join(distRoot, 'shared');

function findFile(base) {
  if (existsSync(base) && statSync(base).isFile()) return base;
  if (existsSync(`${base}.js`)) return `${base}.js`;
  const index = path.join(base, 'index.js');
  return existsSync(index) ? index : null;
}

export async function resolve(specifier, context, nextResolve) {
  let file = null;
  if (specifier.startsWith('@shared/')) {
    file = findFile(path.join(sharedRoot, specifier.slice('@shared/'.length)));
  } else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parent = fileURLToPath(context.parentURL);
    if (parent.startsWith(distRoot + path.sep)) file = findFile(path.resolve(path.dirname(parent), specifier));
  }
  return nextResolve(file ? pathToFileURL(file).href : specifier, context);
}
