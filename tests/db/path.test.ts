import { describe, it, expect } from "vitest";
import { resolveDbPath } from "@/lib/db/path";

describe("resolveDbPath (A12)", () => {
  it.each([undefined, "", "  "])("falls back to data/ml-sizer.db when the value is %j", (value) => {
    expect(resolveDbPath({ DATABASE_PATH: value }, "/repo")).toBe("/repo/data/ml-sizer.db");
  });

  it("resolves a relative path from the working directory", () => {
    expect(resolveDbPath({ DATABASE_PATH: "./data/test.db" }, "/repo")).toBe("/repo/data/test.db");
  });

  it("keeps an absolute path", () => {
    expect(resolveDbPath({ DATABASE_PATH: " /srv/ml/test.db " }, "/repo")).toBe("/srv/ml/test.db");
  });
});
