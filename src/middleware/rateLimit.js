import { rateLimit } from "express-rate-limit";

const isTest = () => process.env.NODE_ENV === "test";

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 150,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: isTest,
  message: { error: "Too many requests. Please try again in a few minutes." },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: isTest,
  message: { error: "Too many authentication attempts. Please try again later." },
});

export const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: isTest,
  message: { error: "AI request limit reached. Please wait a few minutes." },
});
