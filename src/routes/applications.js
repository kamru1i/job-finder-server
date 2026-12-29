import { Readable } from "node:stream";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { optionalAuth, requireAuth, requireRole } from "../middleware/auth.js";
import {
  sendApplicationStatusEmail,
  sendNewApplicationEmail,
} from "../services/email.js";
import { readResumeStream, saveResume } from "../services/storage.js";
import {
  applicationSchema,
  computeDeadlineMeta,
  createHttpError,
  escapeRegex,
  parsePdfDataUrl,
  parseWithZod,
  sanitizeFilename,
  sanitizeText,
  updateApplicationStatusSchema,
} from "../utils/validation.js";

const router = Router();

async function submitApplicationHandler(req, res) {
  const input = parseWithZod(applicationSchema, req.body);
  const pdfBuffer = parsePdfDataUrl(input.resume);
  const filename = sanitizeFilename(input.name);
  const db = await getDb();

  let jobId = null;
  if (input.jobId && ObjectId.isValid(input.jobId)) {
    const job = await db
      .collection("jobs")
      .findOne({ _id: new ObjectId(input.jobId) });
    if (!job) {
      throw createHttpError(404, "The job you are applying for was not found.");
    }
    if (job.status === "closed") {
      throw createHttpError(400, "This job is closed and no longer accepting applications.");
    }
    if (job.status === "draft") {
      throw createHttpError(400, "This job is not published yet.");
    }
    const deadlineMeta = computeDeadlineMeta(job.deadline);
    if (deadlineMeta.isExpired) {
      throw createHttpError(400, "The application deadline for this job has passed.");
    }
    jobId = String(job._id);
  }

  const applicationId = new ObjectId();
  const storageMeta = await saveResume({
    buffer: pdfBuffer,
    filename,
    applicationId: String(applicationId),
  });

  const now = new Date();
  const applicationDoc = {
    _id: applicationId,
    jobId,
    userId: req.user?.id || null,
    name: input.name,
    email: input.email,
    phone: input.phone,
    jobTitle: input.jobTitle,
    companyName: input.companyName,
    yourself: input.yourself,
    coverLetter: input.coverLetter || "",
    aiMatchScore: input.aiMatchScore ?? null,
    resumeFilename: filename,
    resumeSizeBytes: pdfBuffer.length,
    resumeStorage: storageMeta.storageProvider,
    resumePathname: storageMeta.pathname,
    status: "Pending",
    recruiterNotes: "",
    statusHistory: [
      {
        status: "Pending",
        note: "Application submitted.",
        changedAt: now,
        changedBy: req.user?.id || null,
      },
    ],
    appliedAt: now,
    updatedAt: now,
  };

  await db.collection("applications").insertOne(applicationDoc);
  await db.collection("candidateEmail").updateOne(
    { email: input.email },
    { $setOnInsert: { email: input.email, subscribedAt: now } },
    { upsert: true }
  );

  const emailResult = await sendNewApplicationEmail({
    name: input.name,
    email: input.email,
    phone: input.phone,
    jobTitle: input.jobTitle,
    companyName: input.companyName,
    yourself: input.yourself,
    coverLetter: input.coverLetter,
    pdfBuffer,
    filename,
  });

  return res.status(201).json({
    acknowledged: true,
    insertedId: applicationId,
    emailSent: emailResult.sent,
    resumeStorage: storageMeta.storageProvider,
  });
}

router.post("/appliedJob", optionalAuth, submitApplicationHandler);
router.post("/api/applications", optionalAuth, submitApplicationHandler);

router.get("/api/applications/mine", requireAuth, async (req, res) => {
  const db = await getDb();
  const applications = await db
    .collection("applications")
    .find({
      $or: [{ userId: req.user.id }, { email: req.user.email }],
    })
    .sort({ appliedAt: -1 })
    .toArray();

  res.json(applications);
});

router.get(
  "/api/applications",
  requireAuth,
  requireRole("recruiter"),
  async (req, res) => {
    const db = await getDb();
    const filter = {};
    const status = sanitizeText(req.query.status, { singleLine: true });
    const jobId = sanitizeText(req.query.jobId, { singleLine: true });
    const search = sanitizeText(req.query.search, { singleLine: true });

    if (status && status !== "all") {
      filter.status = status;
    }
    if (jobId) {
      filter.jobId = jobId;
    }
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { name: pattern },
        { email: pattern },
        { jobTitle: pattern },
        { companyName: pattern },
      ];
    }

    const applications = await db
      .collection("applications")
      .find(filter)
      .sort({ appliedAt: -1 })
      .toArray();

    res.json(applications);
  }
);

router.patch(
  "/api/applications/:id/status",
  requireAuth,
  requireRole("recruiter"),
  async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      throw createHttpError(400, "Invalid application ID.");
    }

    const input = parseWithZod(updateApplicationStatusSchema, req.body);
    const db = await getDb();
    const now = new Date();

    const existing = await db
      .collection("applications")
      .findOne({ _id: new ObjectId(id) });
    if (!existing) {
      throw createHttpError(404, "Application not found.");
    }

    const noteText =
      input.recruiterNotes !== undefined
        ? input.recruiterNotes
        : existing.recruiterNotes || "";

    const updated = await db.collection("applications").findOneAndUpdate(
      { _id: new ObjectId(id) },
      {
        $set: {
          status: input.status,
          recruiterNotes: noteText,
          updatedAt: now,
        },
        $push: {
          statusHistory: {
            status: input.status,
            note: noteText || `Status updated to ${input.status}.`,
            changedAt: now,
            changedBy: req.user.id,
          },
        },
      },
      { returnDocument: "after" }
    );

    const emailResult = await sendApplicationStatusEmail({
      to: updated.email,
      candidateName: updated.name,
      jobTitle: updated.jobTitle,
      companyName: updated.companyName,
      status: input.status,
      note: input.recruiterNotes || "",
    });

    res.json({
      application: updated,
      emailSent: emailResult.sent,
    });
  }
);

router.get("/api/applications/:id/resume", requireAuth, async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw createHttpError(400, "Invalid application ID.");
  }

  const db = await getDb();
  const application = await db
    .collection("applications")
    .findOne({ _id: new ObjectId(id) });

  if (!application) {
    throw createHttpError(404, "Application not found.");
  }

  const isRecruiter = req.user.role === "recruiter";
  const isOwner =
    application.userId === req.user.id || application.email === req.user.email;

  if (!isRecruiter && !isOwner) {
    throw createHttpError(403, "You do not have permission to view this resume.");
  }

  if (!application.resumePathname) {
    throw createHttpError(404, "No resume file is attached to this application.");
  }

  const stored = await readResumeStream({
    storageProvider: application.resumeStorage,
    pathname: application.resumePathname,
  });

  if (!stored) {
    throw createHttpError(404, "Resume file could not be found in storage.");
  }

  const safeName = sanitizeFilename(application.name);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
  res.setHeader("Cache-Control", "private, no-store");

  if (stored.buffer) {
    return res.send(stored.buffer);
  }

  return Readable.fromWeb(stored.stream).pipe(res);
});

export default router;
