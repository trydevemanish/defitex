import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { UserRole } from "@prisma/client";
import { HttpError } from "../../common/http-error.js";
import { prisma } from "../../db/prisma.js";
import type { LoginInput, RegisterInput } from "./auth.validation.js";

const issuer = "recruitment-api";
const audience = "recruitment-app";
const tokenLifetimeSeconds = 60 * 60;
const bcryptCost = 12;

const dummyPasswordHash = bcrypt.hash(randomBytes(32).toString("hex"), bcryptCost);

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new HttpError(
      500,
      "AUTH_CONFIGURATION_ERROR",
      "Authentication is not configured",
    );
  }
  return new TextEncoder().encode(secret);
}

async function createAccessToken(userId: string) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(`${tokenLifetimeSeconds}s`)
    .sign(getJwtSecret());
}

function safeUser(user: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}) {
  return user;
}

export async function register(input: RegisterInput) {
  const passwordHash = await bcrypt.hash(input.password, bcryptCost);
  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      role: UserRole.VIEWER,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  return {
    user: safeUser(user),
    accessToken: await createAccessToken(user.id),
    tokenType: "Bearer",
    expiresIn: tokenLifetimeSeconds,
  };
}

export async function login(input: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      passwordHash: true,
    },
  });

  const expectedHash = user?.passwordHash ?? (await dummyPasswordHash);
  const passwordMatches = await bcrypt.compare(input.password, expectedHash);

  if (!user || !passwordMatches) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const { passwordHash: _passwordHash, ...userWithoutPassword } = user;
  return {
    user: safeUser(userWithoutPassword),
    accessToken: await createAccessToken(user.id),
    tokenType: "Bearer",
    expiresIn: tokenLifetimeSeconds,
  };
}

export async function getCurrentUser(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new HttpError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  return user;
}
