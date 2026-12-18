// Saves the current code as a numbered version: `npm run save-version`.
//
// 1. Checks the version in package.json has a CHANGELOG entry and a user guide.
// 2. Runs typecheck, lint and tests.
// 3. Commits everything and tags it v<version> (e.g. v0.02).
// 4. Writes a zip of that exact code to ../versions/lift-v0.02.zip.
//
// Versions are 0.01, 0.02 … (src/lib/version.ts); package.json holds the
// semver form, 0.0.1, 0.0.2 …
//
// It refuses to overwrite a version that was already saved: bump the version
// first (src/lib/version.ts + package.json), then run it again. When the owner
// asks to keep the same number, `npm run save-version -- --update` re-saves it:
// the tag moves to the new commit and the zip is replaced.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
// npm needs a shell on Windows (it's npm.cmd); git must not get one, or
// arguments with spaces (commit messages) would be split apart.
const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: root, stdio: "inherit", shell: cmd === "npm" && process.platform === "win32" });
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const short = readFileSync(path.join(root, "src/lib/version.ts"), "utf8").match(/APP_VERSION = "([^"]+)"/)?.[1];
const [major, minor] = (short ?? "").split(".");
const semver = `${Number(major)}.0.${Number(minor)}`;
const tag = `v${short}`;

const fail = (msg) => {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
};

if (!short) fail("Couldn't read APP_VERSION from src/lib/version.ts.");
if (version !== semver) fail(`package.json version should be ${semver} for ${short} (it is ${version}).`);
if (!readFileSync(path.join(root, "CHANGELOG.md"), "utf8").includes(`## ${short} `)) {
  fail(`CHANGELOG.md has no "## ${short} " entry.`);
}
const guide = `docs/user-guides/Lift-User-Guide-v${short}.md`;
if (!existsSync(path.join(root, guide))) fail(`Missing user guide: ${guide}`);
const update = process.argv.includes("--update");
const exists = !!git("tag", "--list", tag);
if (exists && !update) fail(`${tag} is already saved. Bump the version first (or pass --update to re-save it).`);

console.log(`\nChecking the code before saving ${tag}…`);
run("npm", ["run", "check"]);
// Build too, so the app you test always shows the version being saved.
run("npm", ["run", "build"]);

run("git", ["add", "-A"]);
const staged = git("diff", "--cached", "--name-only");
if (staged) {
  run("git", [
    "commit",
    "-q",
    "-m",
    `Lift ${short}${exists ? " (update)" : ""}\n\nSee CHANGELOG.md and ${guide}.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`,
  ]);
}
if (exists) run("git", ["tag", "-d", tag]);
run("git", ["tag", "-a", tag, "-m", `Lift ${short}`]);

const outDir = path.resolve(root, "..", "versions");
mkdirSync(outDir, { recursive: true });
const zip = path.join(outDir, `lift-${tag}.zip`);
run("git", ["archive", "--format=zip", `--prefix=lift-${tag}/`, "-o", zip, tag]);

console.log(`\n✓ Saved ${tag}: git tag ${tag} and ${path.relative(path.resolve(root, ".."), zip)}\n`);
