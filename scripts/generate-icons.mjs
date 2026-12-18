// Renders the app icons in public/icons from the SVG mark below.
// Run with: npm run icons
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
mkdirSync(out, { recursive: true });

const BG = "#111111";
const FG = "#f5f5f3";

const mark = (fill) => `
  <g fill="${fill}">
    <rect x="96" y="176" width="44" height="160" rx="14"/>
    <rect x="372" y="176" width="44" height="160" rx="14"/>
    <rect x="148" y="208" width="34" height="96" rx="11"/>
    <rect x="330" y="208" width="34" height="96" rx="11"/>
    <rect x="182" y="242" width="148" height="28" rx="8"/>
  </g>`;

// Full-bleed square: iOS and Android apply their own corner mask.
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${BG}"/>${mark(FG)}
</svg>`;

// Rounded version for browser tabs.
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="${BG}"/>${mark(FG)}
</svg>`;

writeFileSync(join(out, "icon.svg"), rounded.trim() + "\n");

const targets = [
  ["apple-touch-icon.png", 180, square],
  ["icon-192.png", 192, rounded],
  ["icon-512.png", 512, rounded],
  ["maskable-512.png", 512, square],
  ["favicon-32.png", 32, rounded],
];

for (const [name, size, svg] of targets) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(join(out, name));
  console.log("wrote", name);
}
