// Writes public/sw.js with a unique version per build, so every deploy
// refreshes the offline app shell on installed devices.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 12) || Date.now().toString(36);
const template = readFileSync(join(root, "scripts", "sw.template.js"), "utf8");
writeFileSync(join(root, "public", "sw.js"), template.replace("__BUILD_ID__", version));
console.log(`service worker version ${version}`);
