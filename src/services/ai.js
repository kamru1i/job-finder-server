import { generateText, Output } from "ai";
import { z } from "zod";

const AI_MODEL = "google/gemini-3.7-flash";

function hasAiGatewayAuth() {
  return Boolean(
    process.env.AI_GATEWAY_API_KEY ||
      process.env.VERCEL_OIDC_TOKEN ||
      process.env.VERCEL
  );
}

const STOP_WORDS = new Set([
  "about", "above", "after", "again", "against", "align", "along", "also",
  "among", "another", "apply", "areas", "around", "based", "being", "below",
  "between", "build", "candidate", "close", "closely", "company", "create",
  "cross", "daily", "deliver", "design", "develop", "drive", "ensure", "every",
  "experience", "field", "focus", "from", "functional", "good", "great", "have",
  "help", "high", "including", "into", "join", "knowledge", "level", "like",
  "looking", "maintain", "make", "manage", "meet", "more", "most", "must",
  "need", "needs", "other", "over", "part", "preferred", "plus", "position",
  "proven", "quality", "related", "required", "requirements", "responsible",
  "responsibilities", "role", "seeking", "skills", "solutions", "strong",
  "such", "support", "team", "teams", "that", "their", "them", "then", "there",
  "these", "they", "this", "through", "time", "using", "various", "very",
  "will", "with", "within", "work", "working", "years", "your",
]);

function extractKeywords(text, maxCount = 24) {
  if (!text || typeof text !== "string") return [];
  const freq = new Map();
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));

  for (const token of tokens) {
    const clean = token.replace(/^\.+|\.+$/g, "");
    if (clean.length >= 3 && !STOP_WORDS.has(clean)) {
      freq.set(clean, (freq.get(clean) || 0) + 1);
    }
  }

  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCount)
    .map(([word]) => word);
}

function smartResumeFallback({ job, resumeText, hasPdf }) {
  const jobSource = `${job.jobTitle} ${job.jobCategory} ${job.requirements || ""} ${job.responsibilities || ""} ${job.jobDescription || ""}`;
  const jobKeywords = extractKeywords(jobSource, 18);

  const normalizedResume = (resumeText || "").toLowerCase();
  const hasRichText = normalizedResume.trim().length >= 25;

  let matchedSkills = [];
  let missingSkills = [];
  let score = 58;

  if (hasRichText) {
    for (const kw of jobKeywords) {
      if (normalizedResume.includes(kw)) {
        matchedSkills.push(kw);
      } else {
        missingSkills.push(kw);
      }
    }
    const ratio = jobKeywords.length > 0 ? matchedSkills.length / jobKeywords.length : 0.5;
    score = Math.min(96, Math.max(32, Math.round(35 + ratio * 60)));
    matchedSkills = matchedSkills.slice(0, 8);
    missingSkills = missingSkills.slice(0, 8);
  } else {
    matchedSkills = jobKeywords.slice(0, 4);
    missingSkills = jobKeywords.slice(4, 10);
    score = hasPdf ? 68 : 45;
  }

  const tips = [
    missingSkills.length > 0
      ? `Explicitly highlight experience with ${missingSkills.slice(0, 3).join(", ")} if you have used them.`
      : "Your keyword coverage is already strong — focus on quantified project impact.",
    `Mirror key action verbs and outcomes from the ${job.jobTitle} responsibilities section.`,
    hasPdf && !hasRichText
      ? "Paste a short text summary of your CV below for deeper keyword-by-keyword scoring (AI Gateway is currently offline)."
      : "Include measurable metrics (%, time saved, revenue/users impacted) in your bullet points.",
  ];

  return {
    score,
    summary: hasRichText
      ? `Smart keyword analysis matched ${matchedSkills.length} of ${jobKeywords.length} priority terms for ${job.jobTitle} at ${job.companyName}.`
      : `Baseline rubric generated for ${job.jobTitle} at ${job.companyName}. Configure AI Gateway to enable full PDF parsing and deep semantic matching.`,
    matchedSkills,
    missingSkills,
    tips,
    mode: "smart-analyzer",
  };
}

const matchOutputSchema = z.object({
  score: z.number().min(0).max(100),
  summary: z.string(),
  matchedSkills: z.array(z.string()).max(10),
  missingSkills: z.array(z.string()).max(10),
  tips: z.array(z.string()).max(6),
});

export async function analyzeResumeMatch({ job, pdfBuffer, resumeText }) {
  if (hasAiGatewayAuth()) {
    try {
      const content = [
        {
          type: "text",
          text: [
            "You are an expert technical recruiter and ATS advisor.",
            "Evaluate how well the candidate's resume matches this job posting.",
            `Job Title: ${job.jobTitle}`,
            `Company: ${job.companyName}`,
            `Category: ${job.jobCategory}`,
            `Location / Mode: ${job.jobLocation} (${job.workMode || "On-site"})`,
            `Description: ${job.jobDescription}`,
            `Responsibilities: ${job.responsibilities}`,
            `Requirements: ${job.requirements}`,
            resumeText ? `Candidate Resume Summary:\n${resumeText}` : "",
            "Return a fair match score (0-100), concise summary, matchedSkills, missingSkills, and 3-5 specific improvement tips.",
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ];

      if (pdfBuffer) {
        content.push({
          type: "file",
          mediaType: "application/pdf",
          data: pdfBuffer,
        });
      }

      const { output } = await generateText({
        model: AI_MODEL,
        output: Output.object({ schema: matchOutputSchema }),
        messages: [{ role: "user", content }],
      });

      return { ...output, mode: "ai" };
    } catch (err) {
      console.error("AI resume match failed, using fallback:", err.message);
    }
  }

  return smartResumeFallback({
    job,
    resumeText,
    hasPdf: Boolean(pdfBuffer),
  });
}

const coverLetterOutputSchema = z.object({
  coverLetter: z.string(),
});

export async function generateCoverLetter({
  job,
  applicantName,
  resumeText,
  highlights,
}) {
  if (hasAiGatewayAuth()) {
    try {
      const { output } = await generateText({
        model: AI_MODEL,
        output: Output.object({ schema: coverLetterOutputSchema }),
        prompt: [
          `Write a concise, compelling, professional cover letter (3-4 short paragraphs, plain text) for ${applicantName || "the applicant"}.`,
          `Role: ${job.jobTitle} at ${job.companyName} (${job.jobCategory}, ${job.jobLocation}).`,
          `Requirements: ${job.requirements}`,
          `Responsibilities: ${job.responsibilities}`,
          resumeText ? `Candidate Background: ${resumeText}` : "",
          highlights ? `Candidate Highlights: ${highlights}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      });
      return { coverLetter: output.coverLetter, mode: "ai" };
    } catch (err) {
      console.error("AI cover letter generation failed, using fallback:", err.message);
    }
  }

  const name = applicantName?.trim() || "Applicant";
  const topSkills = extractKeywords(
    `${job.requirements || ""} ${job.responsibilities || ""}`,
    4
  );
  const skillsPhrase =
    topSkills.length > 0 ? topSkills.join(", ") : job.jobCategory;

  const letter = [
    `Dear ${job.companyName} Hiring Team,`,
    "",
    `I am writing to express my strong interest in the ${job.jobTitle} position at ${job.companyName}. With a background aligned with ${skillsPhrase}, I am excited about the opportunity to contribute to your ${job.jobCategory} team.`,
    "",
    highlights?.trim() ||
      (resumeText?.trim()
        ? `My experience directly supports this role: ${resumeText.trim().slice(0, 280)}${resumeText.trim().length > 280 ? "..." : ""}`
        : `Throughout my work, I have focused on delivering dependable, high-impact results while collaborating effectively across teams to meet business and technical goals.`),
    "",
    `Thank you for considering my application. I would welcome the opportunity to discuss how my skills and enthusiasm can add value to ${job.companyName}.`,
    "",
    "Warm regards,",
    name,
  ].join("\n");

  return { coverLetter: letter, mode: "smart-analyzer" };
}

const jobDescriptionOutputSchema = z.object({
  jobDescription: z.string(),
  responsibilities: z.string(),
  requirements: z.string(),
  suggestedSalary: z.string(),
});

export async function generateJobDescription({
  jobTitle,
  companyName,
  jobCategory,
  jobType,
  jobLocation,
  workMode,
  notes,
}) {
  if (hasAiGatewayAuth()) {
    try {
      const { output } = await generateText({
        model: AI_MODEL,
        output: Output.object({ schema: jobDescriptionOutputSchema }),
        prompt: [
          "Write a clear, inclusive, portfolio-grade job circular.",
          `Job Title: ${jobTitle}`,
          `Company: ${companyName}`,
          `Category: ${jobCategory}`,
          `Job Type: ${jobType}`,
          `Location: ${jobLocation} (${workMode})`,
          notes ? `Extra Notes: ${notes}` : "",
          "Format responsibilities as numbered lines (1. ..., 2. ...) and requirements as concise bullet/line items.",
        ]
          .filter(Boolean)
          .join("\n"),
      });
      return { ...output, mode: "ai" };
    } catch (err) {
      console.error("AI job generation failed, using fallback:", err.message);
    }
  }

  return {
    jobDescription: `${companyName} is seeking a motivated ${jobTitle} (${jobType}, ${workMode}) to join our ${jobCategory} team in ${jobLocation}. In this role, you will collaborate with cross-functional partners to deliver high-quality outcomes, continuously improve workflows, and help drive measurable impact.${notes ? ` Key context: ${notes}` : ""}`,
    responsibilities: [
      `1. Own and execute core ${jobCategory.toLowerCase()} deliverables for the ${jobTitle} role.`,
      "2. Collaborate closely with stakeholders to plan milestones and resolve blockers early.",
      "3. Uphold high standards for quality, documentation, and reliability.",
      "4. Track outcomes, gather feedback, and iterate to improve performance.",
      "5. Contribute to a supportive, inclusive, and continuous-learning team culture.",
    ].join("\n"),
    requirements: [
      `• Proven experience or strong portfolio relevant to ${jobTitle}.`,
      `• Solid foundational knowledge in ${jobCategory}.`,
      "• Strong communication, problem-solving, and collaboration skills.",
      `• Comfort working effectively in a ${workMode} (${jobType}) environment.`,
    ].join("\n"),
    suggestedSalary:
      jobType === "Internship"
        ? "$1,200 - $2,000 monthly"
        : jobType === "Part Time"
          ? "$25 - $40 per hour"
          : jobType === "Contractual"
            ? "$45 - $75 per hour"
            : "$75,000 - $105,000 annually",
    mode: "smart-analyzer",
  };
}
