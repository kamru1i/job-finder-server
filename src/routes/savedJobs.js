import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { requireAuth } from "../middleware/auth.js";
import {
  computeDeadlineMeta,
  createHttpError,
  inferWorkMode,
} from "../utils/validation.js";

const router = Router();

router.get("/api/saved-jobs", requireAuth, async (req, res) => {
  const db = await getDb();
  const savedDocs = await db
    .collection("savedJobs")
    .find({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();

  const savedIds = savedDocs.map((doc) => doc.jobId);
  const validObjectIds = savedIds
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));

  const jobs =
    validObjectIds.length > 0
      ? await db
          .collection("jobs")
          .find({ _id: { $in: validObjectIds }, jobTitle: { $exists: true } })
          .toArray()
      : [];

  const jobMap = new Map(jobs.map((job) => [String(job._id), job]));
  const orderedJobs = savedIds
    .map((id) => jobMap.get(id))
    .filter(Boolean)
    .map((job) => ({
      ...job,
      status: job.status || "open",
      workMode: job.workMode || inferWorkMode(job.jobLocation),
      views: Number(job.views || 0),
      ...computeDeadlineMeta(job.deadline),
    }));

  res.json({ savedIds, jobs: orderedJobs });
});

router.post("/api/saved-jobs/:jobId", requireAuth, async (req, res) => {
  const { jobId } = req.params;
  if (!ObjectId.isValid(jobId)) {
    throw createHttpError(400, "Invalid job ID.");
  }

  const db = await getDb();
  const exists = await db
    .collection("jobs")
    .findOne({ _id: new ObjectId(jobId) }, { projection: { _id: 1 } });
  if (!exists) {
    throw createHttpError(404, "Job not found.");
  }

  await db.collection("savedJobs").updateOne(
    { userId: req.user.id, jobId },
    { $setOnInsert: { userId: req.user.id, jobId, createdAt: new Date() } },
    { upsert: true }
  );

  res.status(201).json({ ok: true, jobId });
});

router.delete("/api/saved-jobs/:jobId", requireAuth, async (req, res) => {
  const { jobId } = req.params;
  const db = await getDb();
  await db.collection("savedJobs").deleteOne({ userId: req.user.id, jobId });
  res.json({ ok: true, jobId });
});

export default router;
