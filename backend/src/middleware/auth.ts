import { jwtVerify } from "jose";
import type { RequestHandler } from "express";
import { UserRole } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { HttpError } from "../common/http-error.js";

const issuer = "recruitment-api";
const audience = "recruitment-app";

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new HttpError(
      500,
      "AUTH_CONFIGURATION_ERROR",
      "JWT_SECRET must be configured with at least 32 bytes",
    );
  }

  return new TextEncoder().encode(secret);
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const authorization = req.header("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!token) {
    next(new HttpError(401, "UNAUTHENTICATED", "A valid bearer token is required"));
    return;
  }

  let subject: string;
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer,
      audience,
    });

    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      throw new Error("Token subject is missing");
    }
    subject = payload.sub;
  } catch (error) {
    if (error instanceof HttpError) {
      next(error);
      return;
    }
    next(new HttpError(401, "UNAUTHENTICATED", "The bearer token is invalid or expired"));
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: subject },
    select: { id: true, role: true },
  });

  if (!user) {
    next(new HttpError(401, "UNAUTHENTICATED", "The token user no longer exists"));
    return;
  }

  req.user = user;
  next();
};

export function requireRoles(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new HttpError(401, "UNAUTHENTICATED", "Authentication is required"));
      return;
    }

    if (!roles.includes(req.user.role)) {
      next(new HttpError(403, "FORBIDDEN", "You do not have permission to perform this action"));
      return;
    }

    next();
  };
}
