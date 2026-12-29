import crypto from "node:crypto";
import { jwtVerify, SignJWT } from "jose";

const JWT_ISSUER = "job-finder";
const JWT_EXPIRY = "7d";
let warnedFallback = false;

function getSecretKey() {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.length >= 16) {
    return new TextEncoder().encode(secret);
  }
  if (process.env.NODE_ENV === "test") {
    return new TextEncoder().encode("unit-test-only-auth-secret-key-32-bytes");
  }
  if (!warnedFallback) {
    warnedFallback = true;
    console.warn(
      "AUTH_SECRET is missing or short; configure AUTH_SECRET in environment variables."
    );
  }
  throw new Error("AUTH_SECRET is not properly configured.");
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string" || !storedHash.includes(":")) {
    return false;
  }
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (expectedBuf.length !== derived.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, derived);
}

export async function signToken(user) {
  const key = getSecretKey();
  return new SignJWT({
    sub: String(user._id),
    email: user.email,
    name: user.name,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(JWT_ISSUER)
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRY)
    .sign(key);
}

export async function verifyToken(token) {
  const key = getSecretKey();
  const { payload } = await jwtVerify(token, key, {
    issuer: JWT_ISSUER,
  });
  return {
    id: payload.sub,
    email: payload.email,
    name: payload.name,
    role: payload.role,
  };
}

export function sanitizeUser(user) {
  return {
    _id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone || "",
    headline: user.headline || "",
    company: user.company || "",
    skills: Array.isArray(user.skills) ? user.skills : [],
    createdAt: user.createdAt,
  };
}
