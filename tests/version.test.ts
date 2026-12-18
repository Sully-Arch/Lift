import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_VERSION } from "@/lib/version";

describe("release bookkeeping", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

  it("matches package.json (0.01 is 0.0.1 there)", () => {
    const [major, minor] = APP_VERSION.split(".");
    expect(APP_VERSION).toMatch(/^\d+\.\d{2}$/);
    expect(pkg.version).toBe(`${Number(major)}.0.${Number(minor)}`);
  });

  it("has a changelog entry and a user guide for this version", () => {
    expect(readFileSync("CHANGELOG.md", "utf8")).toContain(`## ${APP_VERSION} `);
    expect(() => readFileSync(`docs/user-guides/Lift-User-Guide-v${APP_VERSION}.md`, "utf8")).not.toThrow();
  });
});
