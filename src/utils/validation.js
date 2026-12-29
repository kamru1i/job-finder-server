import { z } from "zod";

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_PDF_BYTES = 3 * 1024 * 1024;
export const PDF_DATA_URL_PREFIX = "data:application/pdf;base64,";

export const JOB_CATEGORIES = [
  "Software Development",
  "Marketing & Sales",
  "Healthcare & Nursing",
  "Engineering",
  "Human Resources",
  "Finance & Accounting",
  "Education & Training",
  "Customer Service",
  "Retail & Sales",
  "Creative & Design",
];

export const JOB_TYPES = ["Full Time", "Part Time", "Contractual", "Internship"];
export const WORK_MODES = ["Remote", "Hybrid", "On-site"];
export const JOB_STATUSES = ["open", "closed", "draft"];
export const APPLICATION_STATUSES = [
  "Pending",
  "Shortlisted",
  "Interview",
  "Hired",
  "Rejected",
];

export function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sanitizeText(value, { singleLine = false } = {}) {
  if (typeof value !== "string") {
    return "";
  }
  let cleaned = value.replace(/\0/g, "");
  if (singleLine) {
    cleaned = cleaned.replace(/[\r\n\t]+/g, " ");
  }
  return cleaned.trim();
}

export function sanitizeFilename(name) {
  const safe = sanitizeText(name, { singleLine: true })
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  return `${safe || "Applicant"}_CV.pdf`;
}

export function normalizeJobType(value) {
  const lower = sanitizeText(value, { singleLine: true }).toLowerCase();
  if (lower === "full time" || lower === "full-time") return "Full Time";
  if (lower === "part time" || lower === "part-time") return "Part Time";
  if (lower === "contractual" || lower === "contract") return "Contractual";
  if (lower === "internship" || lower === "intern") return "Internship";
  return sanitizeText(value, { singleLine: true }) || "Full Time";
}

export function inferWorkMode(location) {
  const text = sanitizeText(location, { singleLine: true }).toLowerCase();
  if (text.includes("remote")) return "Remote";
  if (text.includes("hybrid")) return "Hybrid";
  return "On-site";
}

export function slugifyCompany(name) {
  return sanitizeText(name, { singleLine: true })
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function parseSalaryRange(salaryStr) {
  if (typeof salaryStr !== "string" || !salaryStr.trim()) {
    return { salaryMin: null, salaryMax: null };
  }

  const matches = salaryStr.match(/\d[\d,]*(?:\.\d+)?/g);
  if (!matches || matches.length === 0) {
    return { salaryMin: null, salaryMax: null };
  }

  let multiplier = 1;
  if (/hour|hr/i.test(salaryStr)) {
    multiplier = 2080;
  } else if (/month|mo\b/i.test(salaryStr)) {
    multiplier = 12;
  } else if (/week|wk/i.test(salaryStr)) {
    multiplier = 52;
  }

  const numbers = matches
    .map((raw) => Number.parseFloat(raw.replace(/,/g, "")))
    .filter((num) => Number.isFinite(num) && num >= 0);

  if (numbers.length === 0) {
    return { salaryMin: null, salaryMax: null };
  }

  const minVal = Math.round(numbers[0] * multiplier);
  const maxVal = Math.round((numbers[1] ?? numbers[0]) * multiplier);

  return {
    salaryMin: Math.min(minVal, maxVal),
    salaryMax: Math.max(minVal, maxVal),
  };
}

export function computeDeadlineMeta(deadline, nowDate = new Date()) {
  if (!deadline || typeof deadline !== "string") {
    return { isExpired: false, isClosingSoon: false, daysRemaining: null };
  }

  const parsed = new Date(`${deadline.slice(0, 10)}T23:59:59.999Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { isExpired: false, isClosingSoon: false, daysRemaining: null };
  }

  const todayStart = new Date(
    Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate())
  );
  const deadlineDay = new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate())
  );
  const diffDays = Math.round((deadlineDay.getTime() - todayStart.getTime()) / 86400000);

  return {
    isExpired: diffDays < 0,
    isClosingSoon: diffDays >= 0 && diffDays <= 7,
    daysRemaining: diffDays,
  };
}

export function parsePdfDataUrl(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(PDF_DATA_URL_PREFIX)) {
    throw createHttpError(
      400,
      "Resume must be provided as a valid PDF data URL."
    );
  }

  const base64Payload = dataUrl.slice(PDF_DATA_URL_PREFIX.length).trim();
  if (!base64Payload || !/^[A-Za-z0-9+/=]+$/.test(base64Payload)) {
    throw createHttpError(400, "Resume PDF data is corrupted or invalid.");
  }

  const buffer = Buffer.from(base64Payload, "base64");
  if (buffer.length === 0) {
    throw createHttpError(400, "Resume PDF file is empty.");
  }
  if (buffer.length > MAX_PDF_BYTES) {
    throw createHttpError(400, "Resume PDF must be 3MB or smaller.");
  }
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw createHttpError(400, "Uploaded file is not a valid PDF document.");
  }

  return buffer;
}

export function parseWithZod(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const firstIssue = result.error.issues?.[0];
    const message = firstIssue
      ? `${firstIssue.path.join(".") ? `${firstIssue.path.join(".")}: ` : ""}${firstIssue.message}`
      : "Invalid request payload.";
    throw createHttpError(400, message);
  }
  return result.data;
}

// Zod Schemas
export const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(EMAIL_REGEX, "Please provide a valid email address."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128),
  role: z.enum(["candidate", "recruiter"]).default("candidate"),
  company: z.string().trim().max(120).optional().default(""),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(EMAIL_REGEX, "Please provide a valid email address."),
  password: z.string().min(1, "Password is required.").max(128),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(40).optional(),
  headline: z.string().trim().max(160).optional(),
  company: z.string().trim().max(120).optional(),
  skills: z.array(z.string().trim().min(1).max(40)).max(25).optional(),
});

export const createJobSchema = z.object({
  jobTitle: z.string().trim().min(2, "Job title is required.").max(150),
  companyName: z.string().trim().min(2, "Company name is required.").max(150),
  jobType: z.string().trim().min(2, "Job type is required.").max(60),
  jobLocation: z.string().trim().min(2, "Job location is required.").max(150),
  workMode: z.enum(WORK_MODES).optional(),
  jobCategory: z.string().trim().min(2, "Job category is required.").max(100),
  jobDescription: z
    .string()
    .trim()
    .min(10, "Job description must be at least 10 characters.")
    .max(6000),
  responsibilities: z
    .string()
    .trim()
    .min(5, "Responsibilities are required.")
    .max(6000),
  requirements: z
    .string()
    .trim()
    .min(5, "Requirements are required.")
    .max(6000),
  salary: z.string().trim().min(1, "Salary is required.").max(120),
  deadline: z.string().trim().min(4, "Deadline is required.").max(40),
  featuredJob: z.boolean().optional().default(false),
  status: z.enum(["open", "draft", "closed"]).optional().default("open"),
});

export const updateJobSchema = createJobSchema.partial();

export const applicationSchema = z.object({
  jobId: z.string().trim().optional(),
  name: z.string().trim().min(2, "Name is required.").max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(EMAIL_REGEX, "Please provide a valid email address."),
  phone: z.string().trim().min(4, "Phone number is required.").max(40),
  jobTitle: z.string().trim().min(1).max(150),
  companyName: z.string().trim().min(1).max(150),
  yourself: z.string().trim().min(5, "Please tell us about yourself.").max(3000),
  coverLetter: z.string().trim().max(5000).optional().default(""),
  aiMatchScore: z.number().min(0).max(100).nullable().optional().default(null),
  resume: z.string().min(1, "Resume PDF is required."),
});

export const updateApplicationStatusSchema = z.object({
  status: z.enum(APPLICATION_STATUSES),
  recruiterNotes: z.string().trim().max(2000).optional(),
});

export const emailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(EMAIL_REGEX, "Please provide a valid email address."),
});

export const createAlertSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(EMAIL_REGEX, "Please provide a valid email address."),
  categories: z.array(z.string().trim().max(100)).max(10).optional().default([]),
  jobTypes: z.array(z.string().trim().max(60)).max(4).optional().default([]),
  workModes: z.array(z.enum(WORK_MODES)).max(3).optional().default([]),
  keywords: z.string().trim().max(120).optional().default(""),
  frequency: z.enum(["daily", "weekly"]).optional().default("daily"),
});

export const aiMatchSchema = z.object({
  jobId: z.string().trim().min(1, "jobId is required."),
  resume: z.string().optional(),
  resumeText: z.string().trim().max(12000).optional().default(""),
});

export const aiCoverLetterSchema = z.object({
  jobId: z.string().trim().min(1, "jobId is required."),
  applicantName: z.string().trim().max(120).optional().default("Candidate"),
  resumeText: z.string().trim().max(12000).optional().default(""),
  highlights: z.string().trim().max(2000).optional().default(""),
});

export const aiGenerateJobSchema = z.object({
  jobTitle: z.string().trim().min(2, "Job title is required.").max(150),
  companyName: z.string().trim().max(150).optional().default("Our Company"),
  jobCategory: z.string().trim().max(100).optional().default("Software Development"),
  jobType: z.string().trim().max(60).optional().default("Full Time"),
  jobLocation: z.string().trim().max(150).optional().default("Remote"),
  workMode: z.enum(WORK_MODES).optional().default("Remote"),
  notes: z.string().trim().max(1500).optional().default(""),
});
