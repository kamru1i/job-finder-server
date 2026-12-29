import crypto from "node:crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import {
  extractBearerToken,
  optionalAuth,
  requireAuth,
} from "../middleware/auth.js";
import { verifyToken } from "../services/auth.js";
import { sendJobAlertDigestEmail } from "../services/email.js";
import {
  createAlertSchema,
  createHttpError,
  emailSchema,
  parseWithZod,
} from "../utils/validation.js";

const router = Router();

router.post("/addEmail", async (req, res) => {
  const { email } = parseWithZod(emailSchema, req.body);
  const db = await getDb();
  const emailsCollection = db.collection("candidateEmail");

  const existing = await emailsCollection.findOne({ email });
  if (existing) {
    return res.status(200).json({
      acknowledged: true,
      alreadySubscribed: true,
      message: "This email is already subscribed.",
    });
  }

  const result = await emailsCollection.insertOne({
    email,
    subscribedAt: new Date(),
  });
  return res.status(201).json({
    acknowledged: result.acknowledged,
    insertedId: result.insertedId,
  });
});

router.get("/api/alerts", requireAuth, async (req, res) => {
  const db = await getDb();
  const isRecruiterAll =
    req.user.role === "recruiter" && req.query.all === "true";

  const filter = isRecruiterAll
    ? {}
    : { $or: [{ userId: req.user.id }, { email: req.user.email }] };

  const alerts = await db
    .collection("jobAlerts")
    .find(filter)
    .sort({ createdAt: -1 })
    .toArray();

  if (isRecruiterAll) {
    const subscriberCount = await db
      .collection("candidateEmail")
      .countDocuments();
    return res.json({ alerts, subscriberCount });
  }

  return res.json({ alerts });
});

router.post("/api/alerts", optionalAuth, async (req, res) => {
  const input = parseWithZod(createAlertSchema, req.body);
  const db = await getDb();

  const alertDoc = {
    ...input,
    userId: req.user?.id || null,
    active: true,
    lastSentAt: null,
    createdAt: new Date(),
  };

  const result = await db.collection("jobAlerts").insertOne(alertDoc);
  await db.collection("candidateEmail").updateOne(
    { email: input.email },
    { $setOnInsert: { email: input.email, subscribedAt: new Date() } },
    { upsert: true }
  );

  res.status(201).json({
    alert: { ...alertDoc, _id: result.insertedId },
  });
});

router.delete("/api/alerts/:id", requireAuth, async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw createHttpError(400, "Invalid alert ID.");
  }

  const db = await getDb();
  const alert = await db
    .collection("jobAlerts")
    .findOne({ _id: new ObjectId(id) });

  if (!alert) {
    throw createHttpError(404, "Alert not found.");
  }

  const isOwner = alert.userId === req.user.id || alert.email === req.user.email;
  if (!isOwner && req.user.role !== "recruiter") {
    throw createHttpError(403, "You do not have permission to delete this alert.");
  }

  await db.collection("jobAlerts").deleteOne({ _id: new ObjectId(id) });
  res.json({ ok: true, deletedId: id });
});

function timingSafeMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

router.post("/api/schedules/job-alerts", async (req, res) => {
  const token = extractBearerToken(req);
  const cronSecret = process.env.CRON_SECRET;

  let authorized = false;
  if (token && cronSecret && timingSafeMatch(token, cronSecret)) {
    authorized = true;
  } else if (token) {
    try {
      const user = await verifyToken(token);
      if (user.role === "recruiter") {
        authorized = true;
      }
    } catch {
      authorized = false;
    }
  }

  if (!authorized) {
    return res.status(401).json({ error: "Unauthorized schedule trigger." });
  }

  const db = await getDb();
  const activeAlerts = await db
    .collection("jobAlerts")
    .find({ active: true })
    .toArray();

  const openJobs = await db
    .collection("jobs")
    .find({
      jobTitle: { $exists: true, $ne: "" },
      $or: [{ status: "open" }, { status: { $exists: false } }],
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .toArray();

  let emailsSent = 0;
  let processed = 0;

  for (const alert of activeAlerts) {
    processed += 1;
    const kw = (alert.keywords || "").toLowerCase();
    const matches = openJobs
      .filter((job) => {
        if (
          alert.categories?.length > 0 &&
          !alert.categories.includes(job.jobCategory)
        ) {
          return false;
        }
        if (alert.jobTypes?.length > 0) {
          const jobTypeLower = (job.jobType || "").toLowerCase();
          if (!alert.jobTypes.some((t) => t.toLowerCase() === jobTypeLower)) {
            return false;
          }
        }
        if (
          alert.workModes?.length > 0 &&
          !alert.workModes.includes(job.workMode || "On-site")
        ) {
          return false;
        }
        if (kw) {
          const haystack = `${job.jobTitle} ${job.companyName} ${job.jobLocation} ${job.jobDescription || ""}`.toLowerCase();
          if (!haystack.includes(kw)) {
            return false;
          }
        }
        return true;
      })
      .slice(0, 6);

    if (matches.length === 0) {
      continue;
    }

    const result = await sendJobAlertDigestEmail({
      to: alert.email,
      jobs: matches,
      frequency: alert.frequency || "daily",
    });

    if (result.sent) {
      emailsSent += 1;
      await db
        .collection("jobAlerts")
        .updateOne({ _id: alert._id }, { $set: { lastSentAt: new Date() } });
    }
  }

  return res.json({ processed, emailsSent, totalActiveAlerts: activeAlerts.length });
});

export default router;
