import { randomBytes } from "node:crypto";
import { beforeAll } from "vitest";

process.env.DATABASE_URL ??= "file:./test.db";
process.env.JWT_SECRET ??= randomBytes(32).toString("base64url");

beforeAll(() => {
  if (!process.env.DATABASE_URL.startsWith("file:")) {
    throw new Error("Tests must use a file-backed SQLite database");
  }
});

