// Loads the TypeScript value engine outside Next.js: resolves the "@/" alias
// and JSON imports so scripts can score the catalog with the real code.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web");

registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith("@/")) return next(specifier, context);
    let path = join(webRoot, specifier.slice(2));
    if (!/\.(json|tsx?)$/.test(path)) path += existsSync(`${path}.ts`) ? ".ts" : ".tsx";
    return { url: pathToFileURL(path).href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.endsWith(".json")) return next(url, context);
    const source = `export default ${readFileSync(new URL(url), "utf8")}`;
    return { format: "module", source, shortCircuit: true };
  },
});

/** Imports a module of the web app, e.g. "lib/habits.ts". */
export function loadModule(path) {
  return import(pathToFileURL(join(webRoot, path)).href);
}

export const loadEngine = () => loadModule("lib/card-value.ts");

export function loadCatalog() {
  return JSON.parse(readFileSync(join(webRoot, "data", "generated", "cards.json"), "utf8")).cards;
}
