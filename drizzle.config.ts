import type { Config } from "drizzle-kit";
import { resolveDbPath } from "./lib/db/path";

export default {
  schema: "./lib/db/schema.ts",
  out: "./lib/db/migrations",
  dialect: "sqlite",
  dbCredentials: {
    url: resolveDbPath(),
  },
} satisfies Config;
