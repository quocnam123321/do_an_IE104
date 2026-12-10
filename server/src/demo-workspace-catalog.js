import { readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";

const assets = new URL("../../web/assets/", import.meta.url);
const scripts = [
  "data/mock-data", "data/student-projects", "data/student-progress", "data/student-evaluations",
  "data/teaching-data", "uit-lecturer-catalog", "data/lecturer-topics", "data/lecturer-merge-catalog",
  "data/student-uit-catalog", "data/student-web-submissions",
];

// Both database seeding and calendar export read the same bundled sample dates.
export async function loadCatalog() {
  const context = createContext({ URLSearchParams, location: { protocol: "file:", search: "" } });
  context.window = context;
  for (const script of scripts) {
    const file = new URL(`js/${script}.js`, assets);
    runInContext(await readFile(file, "utf8"), context, { filename: file.pathname });
  }
  return context.IE104.data;
}
