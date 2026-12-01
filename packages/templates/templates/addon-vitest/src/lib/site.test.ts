import { describe, expect, it } from "vitest";
import packageJson from "__rootPackageJson__";
import { SITE_NAME } from "./site";

// An example to copy: tests live next to the code they test, as *.test.ts(x).
describe("SITE_NAME", () => {
  it("comes from package.json, so renaming the app is a one-line change", () => {
    expect(SITE_NAME).toBe(packageJson.name);
  });
});
