import { fileURLToPath } from "node:url";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import helmet from "helmet";
import { closeDb, getDb } from "./src/config/db.js";
import { requestLogger } from "./src/middleware/logger.js";
import { apiLimiter } from "./src/middleware/rateLimit.js";
import aiRoutes from "./src/routes/ai.js";
import alertRoutes from "./src/routes/alerts.js";
import analyticsRoutes from "./src/routes/analytics.js";
import applicationRoutes from "./src/routes/applications.js";
import authRoutes from "./src/routes/auth.js";
import categoryRoutes from "./src/routes/categories.js";
import jobRoutes from "./src/routes/jobs.js";
import savedJobRoutes from "./src/routes/savedJobs.js";
import { isEmailConfigured } from "./src/services/email.js";
import { isBlobConfigured } from "./src/services/storage.js";

dotenv.config({ quiet: true });

const app = express();
const port = process.env.PORT || 5000;

app.set("trust proxy", 1);

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOptions =
  allowedOrigins.length > 0
    ? {
        origin: allowedOrigins,
        credentials: true,
        optionsSuccessStatus: 200,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization"],
      }
    : {
        origin: "*",
        optionsSuccessStatus: 200,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization"],
      };

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(cors(corsOptions));
app.use(requestLogger);
app.use(express.json({ limit: "4mb" }));
app.use(apiLimiter);

// Graceful shutdown on Vercel Fluid Compute / local restarts
process.on("SIGTERM", async () => {
  await closeDb();
});

// Root & Health routes
app.get("/", (_req, res) => {
  res.send("Job Finder Server Site is running...");
});

app.get("/health", async (_req, res) => {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    res.status(200).json({
      status: "ok",
      database: "connected",
      blobConfigured: isBlobConfigured(),
      emailConfigured: isEmailConfigured(),
      aiConfigured: Boolean(
        process.env.AI_GATEWAY_API_KEY ||
          process.env.VERCEL_OIDC_TOKEN ||
          process.env.VERCEL
      ),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Health check failed:", err.message);
    res.status(503).json({
      status: "error",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
});

// Feature Routes
app.use(authRoutes);
app.use(jobRoutes);
app.use(categoryRoutes);
app.use(savedJobRoutes);
app.use(applicationRoutes);
app.use(alertRoutes);
app.use(analyticsRoutes);
app.use(aiRoutes);

// 404 Handler
app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// Global Error Handler (Express 5 forwards async rejections automatically)
app.use((err, _req, res, _next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      error: "Request payload is too large. Please upload a smaller PDF.",
    });
  }
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({ error: "Invalid JSON payload." });
  }
  if (err?.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }

  console.error("Unhandled server error:", err);
  return res.status(500).json({ error: "Internal server error" });
});

export default app;

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && process.argv[1] === currentFile) {
  app.listen(port, () => {
    console.log(`Job Finder server listening on port ${port}`);
  });
}
