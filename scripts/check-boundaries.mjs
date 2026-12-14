// Module boundary check (TECHNICAL_ARCHITECTURE §4): pure layers must not import UI, DOM-heavy or app code.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('../src/', import.meta.url).pathname;
const RULES = [
  { from: /^(core|sim|game|content)\//, banned: [/^react/, /^three/, /\/(app|ui|render|audio|persistence)\//, /^\.\.\/(app|ui|render|audio|persistence)\//] },
  { from: /^(render|audio|ui)\//, banned: [/\/persistence\//] },
];
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
let bad = 0;
for (const file of walk(ROOT).filter((f) => /\.(ts|tsx)$/.test(f))) {
  const rel = relative(ROOT, file);
  const src = readFileSync(file, 'utf8');
  const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  for (const r of RULES) {
    if (!r.from.test(rel)) continue;
    for (const imp of imports) if (r.banned.some((b) => b.test(imp))) { console.error(`✕ ${rel} imports ${imp}`); bad++; }
  }
  if (/^(core|sim|game|content)\//.test(rel) && /\b(window|document|localStorage|indexedDB)\b/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))) {
    console.error(`✕ ${rel} touches DOM globals`); bad++;
  }
}
if (bad) { console.error(`${bad} boundary violation(s)`); process.exit(1); }
console.log('✓ module boundaries OK');
