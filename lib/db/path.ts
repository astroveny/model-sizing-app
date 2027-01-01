import path from "path";

/**
 * SQLite file path: DATABASE_PATH (absolute, or relative to the working directory),
 * or data/ml-sizer.db when unset or blank. Shared by the app and drizzle.config.ts.
 */
export function resolveDbPath(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
): string {
  return path.resolve(cwd, env.DATABASE_PATH?.trim() || path.join("data", "ml-sizer.db"));
}
