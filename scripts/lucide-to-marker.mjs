// node scripts/lucide-to-marker.mjs [--check]
// Troca, em src/, os imports de "lucide-react" dos nomes que têm ícone de marcador em
// src/components/icons/lucide-marker.tsx. Os outros nomes (e os `type`) continuam vindo do lucide.
// Rodar de novo depois de acrescentar nomes ao lucide-marker.tsx. --check só lista o que mudaria.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const markerFile = path.join(root, "src/components/icons/lucide-marker.tsx");
const markerSource = fs.readFileSync(markerFile, "utf8");
const names = new Set([
  ...[...markerSource.matchAll(/export const (\w+) = fromMarker/g)].map((m) => m[1]),
  ...[...markerSource.matchAll(/(\w+) as (\w+Icon)/g)].map((m) => m[2]),
]);
const target = "@/components/icons/lucide-marker";
const check = process.argv.includes("--check");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?)$/.test(entry.name) && full !== markerFile) out.push(full);
  }
  return out;
}

let files = 0;
let moved = 0;
for (const file of walk(path.join(root, "src"))) {
  const source = fs.readFileSync(file, "utf8");
  if (!source.includes('"lucide-react"') && !source.includes(`"${target}"`)) continue;
  let next = source.replace(/import\s*\{([^}]*)\}\s*from\s*"lucide-react";?/g, (whole, list) => {
    const specs = list.split(",").map((spec) => spec.trim()).filter(Boolean);
    const keep = [];
    const take = [];
    for (const spec of specs) {
      const imported = spec.replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
      if (!spec.startsWith("type ") && names.has(imported)) take.push(spec);
      else keep.push(spec);
    }
    if (!take.length) return whole;
    moved += take.length;
    const lines = [];
    if (keep.length) lines.push(`import { ${keep.join(", ")} } from "lucide-react";`);
    lines.push(`import { ${take.join(", ")} } from "${target}";`);
    return lines.join("\n");
  });
  // Um import só do lucide-marker por arquivo (rodadas seguidas acrescentam nomes).
  const targetImport = new RegExp(String.raw`import\s*\{([^}]*)\}\s*from\s*"` + target + String.raw`";?\n?`, "g");
  const found = [...next.matchAll(targetImport)];
  if (found.length > 1) {
    const all = [...new Set(found.flatMap((m) => m[1].split(",").map((spec) => spec.trim()).filter(Boolean)))];
    let first = true;
    next = next.replace(targetImport, () => {
      if (!first) return "";
      first = false;
      return `import { ${all.join(", ")} } from "${target}";\n`;
    });
  }
  if (next !== source) {
    files += 1;
    if (check) console.log(path.relative(root, file));
    else fs.writeFileSync(file, next);
  }
}
console.log(`${check ? "Mudaria" : "Mudou"} ${files} arquivos, ${moved} ícones.`);
