import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rateLimit.js";
import {
  analyzeResumeMatch,
  generateCoverLetter,
  generateJobDescription,
} from "../services/ai.js";
import {
  aiCoverLetterSchema,
  aiGenerateJobSchema,
  aiMatchSchema,
  createHttpError,
  parsePdfDataUrl,
  parseWithZod,
} from "../utils/validation.js";

const router = Router();

router.post("/api/ai/match-resume", aiLimiter, async (req, res) => {
  const input = parseWithZod(aiMatchSchema, req.body);

  if (!ObjectId.isValid(input.jobId)) {
    throw createHttpError(400, "Invalid job ID.");
  }

  const db = await getDb();
  const job = await db
    .collection("jobs")
    .findOne({ _id: new ObjectId(input.jobId) });
  if (!job || !job.jobTitle) {
    throw createHttpError(404, "Job not found.");
  }

  const pdfBuffer = input.resume ? parsePdfDataUrl(input.resume) : null;
  if (!pdfBuffer && !input.resumeText) {
    throw createHttpError(
      400,
      "Please upload a PDF resume or paste your resume summary."
    );
  }

  const analysis = await analyzeResumeMatch({
    job,
    pdfBuffer,
    resumeText: input.resumeText,
  });

  res.json(analysis);
});

router.post("/api/ai/cover-letter", aiLimiter, async (req, res) => {
  const input = parseWithZod(aiCoverLetterSchema, req.body);

  if (!ObjectId.isValid(input.jobId)) {
    throw createHttpError(400, "Invalid job ID.");
  }

  const db = await getDb();
  const job = await db
    .collection("jobs")
    .findOne({ _id: new ObjectId(input.jobId) });
  if (!job || !job.jobTitle) {
    throw createHttpError(404, "Job not found.");
  }

  const result = await generateCoverLetter({
    job,
    applicantName: input.applicantName,
    resumeText: input.resumeText,
    highlights: input.highlights,
  });

  res.json(result);
});

router.post(
  "/api/ai/generate-job",
  requireAuth,
  requireRole("recruiter"),
  aiLimiter,
  async (req, res) => {
    const input = parseWithZod(aiGenerateJobSchema, req.body);
    const result = await generateJobDescription(input);
    res.json(result);
  }
);

export default router;
