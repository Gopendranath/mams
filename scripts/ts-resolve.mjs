// Module resolution for running the TypeScript entry points (seed scripts)
// directly on Node's built-in type stripping. Node understands TypeScript but
// not the `@/*` path alias from tsconfig.json, nor extensionless relative
// imports. This hook adds both. It registers no dependencies and does not
// transform code.
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const sourceRoot = resolvePath(root, "src");
const extensions = [".ts", ".tsx", ".mts", ".js", ".mjs", ".cjs", ".json"];

function findFile(base) {
  for (const candidate of [
    base,
    ...extensions.map((extension) => base + extension),
    ...extensions.map((extension) => resolvePath(base, `index${extension}`)),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    let base;
    if (specifier.startsWith("@/")) {
      base = resolvePath(sourceRoot, specifier.slice(2));
    } else if (
      specifier.startsWith(".") &&
      context.parentURL?.startsWith("file:")
    ) {
      base = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier);
    }

    if (base) {
      const file = findFile(base);
      if (file) {
        return { url: pathToFileURL(file).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});
