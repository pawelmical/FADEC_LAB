import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] || join(here, '../..'));
const output = join(root, 'vendor/codemirror');
await mkdir(output, { recursive: true });

const { metafile } = await build({
  absWorkingDir: here,
  entryPoints: ['entry.js'],
  outfile: join(output, 'editor.js'),
  bundle: true,
  format: 'esm',
  target: ['es2020'],
  minify: true,
  legalComments: 'eof',
  metafile: true,
});

const dependencies = new Set();
for (const input of Object.keys(metafile.inputs)) {
  const match = input.match(/^node_modules\/(@[^/]+\/[^/]+|[^/]+)/);
  if (match) dependencies.add(match[1]);
}
const notices = [];
for (const name of [...dependencies].sort()) {
  const path = join(here, 'node_modules', name);
  const pkg = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
  let terms;
  for (const filename of ['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'COPYING']) {
    try {
      terms = await readFile(join(path, filename), 'utf8');
      break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (!terms) throw new Error('Missing license for ' + name);
  notices.push(name + '@' + pkg.version + '\n\n' + terms.trim());
}
await writeFile(join(output, 'LICENSES.txt'), notices.join('\n\n---\n\n') + '\n');
console.log(relative(root, join(output, 'editor.js')));
