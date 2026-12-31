import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Keep the reference tests independent of a dev server or a separate TS runtime.
// Relative imports in a data URL must themselves resolve to absolute URLs.
function moduleUrl(file) {
  const source = readFileSync(file, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  const code = outputText.replace(/from ['"](.+?)['"]/g, (_, id) =>
    `from '${id.startsWith('.') ? moduleUrl(new URL(id + '.ts', file)) : import.meta.resolve(id)}'`);
  return 'data:text/javascript;base64,' + Buffer.from(code + `\n//# sourceURL=${file.href}`).toString('base64');
}

export const loadModule = name => import(moduleUrl(new URL(`../src/engine/natupy/${name}.ts`, import.meta.url)));
