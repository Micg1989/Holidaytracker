/**
 * Builds `holiday-tracker.html` — the whole app as one self-contained file that works
 * by double-clicking, with no server and no internet connection.
 *
 * Browsers block ES module imports over file://, so the modules are concatenated into
 * a single classic script. That only works while every top-level name across all the
 * modules is unique, so the build checks for collisions and fails loudly rather than
 * emitting a file that is subtly broken.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const ENTRY = join(root, 'src/ui/app.js');

/** Matches `import <clause> from '<specifier>'`, including imports spread over several lines. */
const IMPORT_RE = /import\s+([^;]*?)\s+from\s+['"]([^'"]+)['"];?/g;
/** Matches a re-export or bare `export { … };` statement at the start of a line. */
const EXPORT_LIST_RE = /^export\s*\{[^}]*\}\s*(?:from\s*['"][^'"]+['"])?;?\s*$/gm;

/** Depth-first walk from the entry, emitting dependencies before the files that need them. */
async function collectModules(entry) {
  const order = [];
  const state = new Map(); // path -> 'visiting' | 'done'

  async function visit(path) {
    if (state.get(path) === 'done') return;
    // A module already being visited means a circular import. ES modules allow it, and
    // so does this build as long as the values are only used at call time — which they
    // are, since the cycle here is view modules calling back into the app shell.
    if (state.get(path) === 'visiting') return;
    state.set(path, 'visiting');

    const source = await readFile(path, 'utf8');
    for (const [, , specifier] of source.matchAll(IMPORT_RE)) {
      if (!specifier.startsWith('.')) {
        throw new Error(`${relative(root, path)} imports "${specifier}". Only relative imports can be bundled.`);
      }
      await visit(resolve(dirname(path), specifier));
    }

    state.set(path, 'done');
    order.push({ path, source });
  }

  await visit(entry);
  return order;
}

/**
 * Strip the module syntax, leaving plain top-level declarations.
 *
 * Aliased imports (`import { today as todayIso }`) need care: once the import line is
 * gone the alias refers to nothing, which produced a build that loaded fine and then
 * threw the moment the relevant button was pressed. Each alias is replaced with an
 * explicit assignment instead.
 */
function stripModuleSyntax(source, { path = '', aliasSources = null } = {}) {
  return source
    .replace(IMPORT_RE, (statement, clause, specifier) => {
      if (clause.trim().startsWith('*')) {
        throw new Error(`${relative(root, path)} uses a namespace import ("${clause.trim()}"), which cannot be bundled.`);
      }
      const braces = clause.match(/\{([\s\S]*)\}/);
      if (!braces) {
        throw new Error(`${relative(root, path)} uses a default import ("${clause.trim()}"), which cannot be bundled.`);
      }

      const aliases = braces[1]
        .split(',')
        .map((binding) => binding.trim())
        .filter(Boolean)
        .map((binding) => binding.split(/\s+as\s+/).map((part) => part.trim()))
        .filter((parts) => parts.length === 2);

      if (aliasSources) {
        for (const [original] of aliases) {
          aliasSources.push({ original, from: resolve(dirname(path), specifier), in: path });
        }
      }
      return aliases.map(([original, alias]) => `const ${alias} = ${original};`).join('\n');
    })
    .replace(EXPORT_LIST_RE, '')
    .replace(/^export\s+default\s+/gm, 'var __default = ')
    .replace(/^export\s+/gm, '');
}

/** Top-level declaration names, used to detect collisions between modules. */
function topLevelNames(source) {
  const names = [];
  const declaration = /^(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm;
  for (const match of source.matchAll(declaration)) names.push(match[1]);
  return names;
}

const modules = await collectModules(ENTRY);

// Fail early on a name defined in two modules: concatenation would silently keep one.
const emitOrder = new Map(modules.map((module, index) => [module.path, index]));
const aliasSources = [];
const seen = new Map();
const clashes = [];

const stripped = modules.map((module) => ({
  path: module.path,
  code: stripModuleSyntax(module.source, { path: module.path, aliasSources }),
}));

for (const module of stripped) {
  for (const name of topLevelNames(module.code)) {
    const owner = seen.get(name);
    if (owner && owner !== module.path) {
      clashes.push(`  "${name}" is declared in both ${relative(root, owner)} and ${relative(root, module.path)}`);
    }
    seen.set(name, module.path);
  }
}
if (clashes.length) {
  console.error('Cannot build a single file: these top-level names collide.\n');
  console.error(clashes.join('\n'));
  console.error('\nRename one of each pair, then run the build again.');
  process.exit(1);
}

// An alias assignment runs where it sits, so the module it reads from has to already
// have been emitted. Circular imports make that possible to get wrong.
const badAliases = aliasSources.filter((alias) => emitOrder.get(alias.from) > emitOrder.get(alias.in));
if (badAliases.length) {
  console.error('Cannot build a single file: these aliased imports come from modules emitted later.\n');
  for (const alias of badAliases) {
    console.error(`  "${alias.original}" in ${relative(root, alias.in)} comes from ${relative(root, alias.from)}`);
  }
  console.error('\nImport the name without renaming it, then run the build again.');
  process.exit(1);
}

const script = stripped
  .map((module) => `/* ---- ${relative(root, module.path)} ---- */\n${module.code.trim()}`)
  .join('\n\n');

const MIME_TYPES = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** Read an asset and return it as a data: URI. */
async function dataUri(relativePath) {
  const extension = extname(relativePath).toLowerCase();
  const mime = MIME_TYPES[extension];
  if (!mime) throw new Error(`No MIME type known for ${relativePath}. Add it to MIME_TYPES.`);
  const bytes = await readFile(join(root, relativePath));
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

let html = await readFile(join(root, 'index.html'), 'utf8');

// Stylesheets become one inline <style>, in the order they were linked — theme.css has
// to come first because styles.css consumes its variables.
const stylesheets = [...html.matchAll(/[ \t]*<link\s+rel="stylesheet"\s+href="([^"]+)"\s*\/?>\n?/g)];
const css = await Promise.all(stylesheets.map(([, href]) => readFile(join(root, href), 'utf8')));
html = html.replace(stylesheets[0][0], `  <style>\n${css.join('\n')}\n  </style>\n`);
for (const [tag] of stylesheets.slice(1)) html = html.replace(tag, '');

// Every remaining href/src/srcset pointing at a file becomes a data: URI. Driving this
// off the markup rather than a hardcoded list means adding an asset cannot silently
// leave a broken reference in the single-file build.
const references = new Set(
  [...html.matchAll(/(?:href|src|srcset)="(?!data:|#)([^"]+)"/g)]
    .map((match) => match[1])
    .filter((value) => value !== 'src/ui/app.js'),
);
for (const reference of references) {
  html = html.replaceAll(`"${reference}"`, `"${await dataUri(reference)}"`);
}

html = html.replace(
  /[ \t]*<script type="module" src="src\/ui\/app\.js"><\/script>/,
  `  <script>\n${script}\n  </script>`,
);

// Only real attribute references matter; a mention of assets/ in a comment is harmless.
const leftovers = [...html.matchAll(/(?:href|src|srcset)="(?!data:)([^"]*)"/g)]
  .map((match) => match[1])
  .filter((value) => !value.startsWith('#'));

if (leftovers.length || html.includes('type="module"')) {
  console.error('Build failed: the output still references external files:', leftovers);
  process.exit(1);
}

const outputPath = join(root, 'holiday-tracker.html');
await writeFile(outputPath, html, 'utf8');

const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(0);
console.log(`Built ${relative(root, outputPath)} (${kb} KB) from ${modules.length} modules.`);
console.log('This single file can be double-clicked, emailed, or kept on a shared drive.');
