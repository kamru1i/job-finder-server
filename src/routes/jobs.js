import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { optionalAuth, requireAuth, requireRole } from "../middleware/auth.js";
import {
  computeDeadlineMeta,
  createHttpError,
  createJobSchema,
  escapeRegex,
  inferWorkMode,
  normalizeJobType,
  parseSalaryRange,
  parseWithZod,
  sanitizeText,
  slugifyCompany,
  updateJobSchema,
} from "../utils/validation.js";

const router = Router();

function enrichJob(job) {
  const deadlineMeta = computeDeadlineMeta(job.deadline);
  return {
    ...job,
    status: job.status || "open",
    workMode: job.workMode || inferWorkMode(job.jobLocation),
    views: Number(job.views || 0),
    ...deadlineMeta,
  };
}

async function listJobsHandler(req, res) {
  const db = await getDb();
  const jobsCollection = db.collection("jobs");

  const filter = { jobTitle: { $exists: true, $ne: "" } };

  const category = sanitizeText(req.query.category, { singleLine: true });
  const jobType = sanitizeText(req.query.jobType, { singleLine: true });
  const workMode = sanitizeText(req.query.workMode, { singleLine: true });
  const search = sanitizeText(req.query.search, { singleLine: true });
  const company = sanitizeText(req.query.company, { singleLine: true });
  const statusParam = sanitizeText(req.query.status, { singleLine: true });
  const minSalary = Number.parseFloat(req.query.minSalary);
  const maxSalary = Number.parseFloat(req.query.maxSalary);
  const sortKey = sanitizeText(req.query.sort, { singleLine: true }) || "newest";

  // Non-recruiters only see open jobs (or legacy docs without status).
  const isRecruiter = req.user?.role === "recruiter";
  if (statusParam === "all" && isRecruiter) {
    // No status restriction
  } else if (["open", "closed", "draft"].includes(statusParam) && (isRecruiter || statusParam === "open")) {
    if (statusParam === "open") {
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ status: "open" }, { status: { $exists: false } }] },
      ];
    } else {
      filter.status = statusParam;
    }
  } else if (!isRecruiter || statusParam !== "all") {
    filter.$and = [
      ...(filter.$and || []),
      { $or: [{ status: "open" }, { status: { $exists: false } }] },
    ];
  }

  if (category) {
    filter.jobCategory = category;
  }
  if (req.query.featured === "true") {
    filter.featuredJob = true;
  }
  if (jobType) {
    filter.jobType = new RegExp(`^${escapeRegex(jobType)}$`, "i");
  }
  if (workMode && ["Remote", "Hybrid", "On-site"].includes(workMode)) {
    filter.workMode = workMode;
  }
  if (company) {
    filter.companyName = new RegExp(`^${escapeRegex(company)}$`, "i");
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { jobTitle: pattern },
          { companyName: pattern },
          { jobLocation: pattern },
          { jobCategory: pattern },
          { jobDescription: pattern },
        ],
      },
    ];
  }

  if (Number.isFinite(minSalary) && minSalary > 0) {
    filter.salaryMax = { ...(filter.salaryMax || {}), $gte: minSalary };
  }
  if (Number.isFinite(maxSalary) && maxSalary > 0) {
    filter.salaryMin = { ...(filter.salaryMin || {}), $lte: maxSalary };
  }

  let sortObj = { createdAt: -1, _id: -1 };
  if (sortKey === "deadline") {
    sortObj = { deadline: 1, _id: -1 };
  } else if (sortKey === "salary_desc") {
    sortObj = { salaryMax: -1, _id: -1 };
  } else if (sortKey === "salary_asc") {
    sortObj = { salaryMin: 1, _id: -1 };
  } else if (sortKey === "popular") {
    sortObj = { views: -1, _id: -1 };
  }

  const hasPagination =
    req.query.page !== undefined || req.query.limit !== undefined;

  if (!hasPagination) {
    const docs = await jobsCollection.find(filter).sort(sortObj).toArray();
    return res.json(docs.map(enrichJob));
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 9));
  const skip = (page - 1) * limit;

  const [docs, total] = await Promise.all([
    jobsCollection.find(filter).sort(sortObj).skip(skip).limit(limit).toArray(),
    jobsCollection.countDocuments(filter),
  ]);

  return res.json({
    jobs: docs.map(enrichJob),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}

router.get("/allJobs", optionalAuth, listJobsHandler);
router.get("/api/jobs", optionalAuth, listJobsHandler);

async function getJobByIdHandler(req, res) {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    return res.status(400).json({ error: "Invalid job ID." });
  }

  const db = await getDb();
  const job = await db.collection("jobs").findOne({ _id: new ObjectId(id) });

  if (!job || !job.jobTitle) {
    return res.status(404).json({ error: "Job not found." });
  }

  const applicationCount = await db
    .collection("applications")
    .countDocuments({ jobId: id });

  return res.json({
    ...enrichJob(job),
    companySlug: slugifyCompany(job.companyName),
    applicationCount,
  });
}

router.get("/jobs/:id", getJobByIdHandler);
router.get("/api/jobs/:id", getJobByIdHandler);

router.post("/api/jobs/:id/view", async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    return res.status(400).json({ error: "Invalid job ID." });
  }

  const db = await getDb();
  await db
    .collection("jobs")
    .updateOne({ _id: new ObjectId(id) }, { $inc: { views: 1 } });

  return res.json({ ok: true });
});

async function createJobHandler(req, res) {
  const input = parseWithZod(createJobSchema, req.body);
  const { salaryMin, salaryMax } = parseSalaryRange(input.salary);

  const jobDoc = {
    ...input,
    jobType: normalizeJobType(input.jobType),
    workMode: input.workMode || inferWorkMode(input.jobLocation),
    salaryMin,
    salaryMax,
    views: 0,
    featuredJob: Boolean(input.featuredJob),
    status: input.status || "open",
    createdBy: req.user.id,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const db = await getDb();
  const result = await db.collection("jobs").insertOne(jobDoc);

  return res.status(201).json({
    acknowledged: result.acknowledged,
    insertedId: result.insertedId,
    job: enrichJob({ ...jobDoc, _id: result.insertedId }),
  });
}

router.post("/addJob", requireAuth, requireRole("recruiter"), createJobHandler);
router.post("/api/jobs", requireAuth, requireRole("recruiter"), createJobHandler);

router.patch("/api/jobs/:id", requireAuth, requireRole("recruiter"), async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw createHttpError(400, "Invalid job ID.");
  }

  const updates = parseWithZod(updateJobSchema, req.body);
  if (Object.keys(updates).length === 0) {
    throw createHttpError(400, "No update fields provided.");
  }

  if (updates.jobType) {
    updates.jobType = normalizeJobType(updates.jobType);
  }
  if (updates.salary) {
    const { salaryMin, salaryMax } = parseSalaryRange(updates.salary);
    updates.salaryMin = salaryMin;
    updates.salaryMax = salaryMax;
  }
  if (updates.jobLocation && !updates.workMode) {
    updates.workMode = inferWorkMode(updates.jobLocation);
  }

  const db = await getDb();
  const updated = await db.collection("jobs").findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: { ...updates, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw createHttpError(404, "Job not found.");
  }

  return res.json({ job: enrichJob(updated) });
});

router.delete("/api/jobs/:id", requireAuth, requireRole("recruiter"), async (req, res) => {
  const { id } = req.params;
  if (!ObjectId.isValid(id)) {
    throw createHttpError(400, "Invalid job ID.");
  }

  const db = await getDb();
  const result = await db
    .collection("jobs")
    .deleteOne({ _id: new ObjectId(id) });

  if (result.deletedCount === 0) {
    throw createHttpError(404, "Job not found.");
  }

  await db.collection("savedJobs").deleteMany({ jobId: id });

  return res.json({ acknowledged: true, deletedId: id });
});

router.get("/api/companies", async (_req, res) => {
  const db = await getDb();
  const companies = await db
    .collection("jobs")
    .aggregate([
      {
        $match: {
          jobTitle: { $exists: true, $ne: "" },
          $or: [{ status: "open" }, { status: { $exists: false } }],
        },
      },
      {
        $group: {
          _id: "$companyName",
          openPositions: { $sum: 1 },
          categories: { $addToSet: "$jobCategory" },
          locations: { $addToSet: "$jobLocation" },
          totalViews: { $sum: { $ifNull: ["$views", 0] } },
          featuredCount: {
            $sum: { $cond: [{ $eq: ["$featuredJob", true] }, 1, 0] },
          },
        },
      },
      { $sort: { openPositions: -1, _id: 1 } },
    ])
    .toArray();

  const formatted = companies
    .filter((c) => c._id)
    .map((c) => ({
      slug: slugifyCompany(c._id),
      companyName: c._id,
      openPositions: c.openPositions,
      categories: c.categories.filter(Boolean),
      locations: c.locations.filter(Boolean),
      totalViews: c.totalViews,
      featuredCount: c.featuredCount,
    }));

  res.json(formatted);
});

router.get("/api/companies/:slug", async (req, res) => {
  const { slug } = req.params;
  const db = await getDb();
  const openJobs = await db
    .collection("jobs")
    .find({
      jobTitle: { $exists: true, $ne: "" },
      $or: [{ status: "open" }, { status: { $exists: false } }],
    })
    .sort({ createdAt: -1, _id: -1 })
    .toArray();

  const matchingJobs = openJobs.filter(
    (job) => slugifyCompany(job.companyName) === slug
  );

  if (matchingJobs.length === 0) {
    throw createHttpError(404, "Company not found.");
  }

  const companyName = matchingJobs[0].companyName;
  const categories = [...new Set(matchingJobs.map((j) => j.jobCategory).filter(Boolean))];
  const locations = [...new Set(matchingJobs.map((j) => j.jobLocation).filter(Boolean))];
  const workModes = [
    ...new Set(
      matchingJobs.map((j) => j.workMode || inferWorkMode(j.jobLocation))
    ),
  ];

  res.json({
    company: {
      slug,
      companyName,
      openPositions: matchingJobs.length,
      categories,
      locations,
      workModes,
      totalViews: matchingJobs.reduce((sum, j) => sum + Number(j.views || 0), 0),
    },
    jobs: matchingJobs.map(enrichJob),
  });
});

export default router;
