import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { requireAuth } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rateLimit.js";
import {
  hashPassword,
  sanitizeUser,
  signToken,
  verifyPassword,
} from "../services/auth.js";
import {
  createHttpError,
  loginSchema,
  parseWithZod,
  registerSchema,
  updateProfileSchema,
} from "../utils/validation.js";

const router = Router();

router.post("/api/auth/register", authLimiter, async (req, res) => {
  const input = parseWithZod(registerSchema, req.body);
  const db = await getDb();
  const users = db.collection("users");

  const existing = await users.findOne({ email: input.email });
  if (existing) {
    throw createHttpError(409, "An account with this email already exists.");
  }

  const passwordHash = await hashPassword(input.password);
  const userDoc = {
    name: input.name,
    email: input.email,
    passwordHash,
    role: input.role,
    phone: "",
    headline: "",
    company: input.company || "",
    skills: [],
    createdAt: new Date(),
  };

  const result = await users.insertOne(userDoc);
  const user = { ...userDoc, _id: result.insertedId };
  const token = await signToken(user);

  res.status(201).json({ token, user: sanitizeUser(user) });
});

router.post("/api/auth/login", authLimiter, async (req, res) => {
  const input = parseWithZod(loginSchema, req.body);
  const db = await getDb();
  const user = await db.collection("users").findOne({ email: input.email });

  if (!user) {
    throw createHttpError(401, "Invalid email or password.");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw createHttpError(401, "Invalid email or password.");
  }

  const token = await signToken(user);
  res.json({ token, user: sanitizeUser(user) });
});

router.get("/api/auth/me", requireAuth, async (req, res) => {
  if (!ObjectId.isValid(req.user.id)) {
    throw createHttpError(401, "Invalid session.");
  }
  const db = await getDb();
  const user = await db
    .collection("users")
    .findOne({ _id: new ObjectId(req.user.id) });

  if (!user) {
    throw createHttpError(404, "User account not found.");
  }

  res.json({ user: sanitizeUser(user) });
});

router.patch("/api/auth/me", requireAuth, async (req, res) => {
  if (!ObjectId.isValid(req.user.id)) {
    throw createHttpError(401, "Invalid session.");
  }
  const updates = parseWithZod(updateProfileSchema, req.body);
  if (Object.keys(updates).length === 0) {
    throw createHttpError(400, "No profile fields provided.");
  }

  const db = await getDb();
  const result = await db.collection("users").findOneAndUpdate(
    { _id: new ObjectId(req.user.id) },
    { $set: { ...updates, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  if (!result) {
    throw createHttpError(404, "User account not found.");
  }

  res.json({ user: sanitizeUser(result) });
});

export default router;
