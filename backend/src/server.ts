import "dotenv/config";
import { app } from "./app.js";
import { prisma } from "./db/prisma.js";

const port = Number(process.env.PORT ?? "4000");
const jwtSecret = process.env.JWT_SECRET;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port");
}
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be configured");
}
if (!jwtSecret || Buffer.byteLength(jwtSecret, "utf8") < 32) {
  throw new Error("JWT_SECRET must be configured with at least 32 bytes");
}

await prisma.$connect();

const server = app.listen(port, () => {
  console.log(`Recruitment API listening on port ${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  });
}
