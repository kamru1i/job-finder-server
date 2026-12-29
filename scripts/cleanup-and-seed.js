import dotenv from "dotenv";
import { ObjectId } from "mongodb";
import { closeDb, ensureIndexes, getDb } from "../src/config/db.js";
import { hashPassword } from "../src/services/auth.js";
import {
  inferWorkMode,
  normalizeJobType,
  parseSalaryRange,
} from "../src/utils/validation.js";

dotenv.config({ quiet: true });

const JUNK_IDS = ["671607e4fa4e99158e54a997", "6717afcf431bfe064ae86320"];

function offsetDateIso(daysFromNow) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const db = await getDb();
  const jobsCol = db.collection("jobs");

  // 1. Delete corrupt documents without jobTitle (legacy stray email docs in jobs collection)
  const missingTitleRes = await jobsCol.deleteMany({
    $or: [{ jobTitle: { $exists: false } }, { jobTitle: "" }, { jobTitle: null }],
  });
  console.log(`Deleted ${missingTitleRes.deletedCount} corrupt job documents without jobTitle.`);

  // 2. Delete known junk test job documents
  const junkObjectIds = JUNK_IDS.filter((id) => ObjectId.isValid(id)).map(
    (id) => new ObjectId(id)
  );
  const junkRes = await jobsCol.deleteMany({ _id: { $in: junkObjectIds } });
  console.log(`Deleted ${junkRes.deletedCount} junk test job documents.`);

  // 3. Normalize all remaining real job documents
  const realJobs = await jobsCol.find({}).sort({ _id: 1 }).toArray();
  const now = Date.now();
  let updatedCount = 0;

  for (let i = 0; i < realJobs.length; i += 1) {
    const job = realJobs[i];
    const normalizedType = normalizeJobType(job.jobType);
    const workMode = job.workMode || inferWorkMode(job.jobLocation);
    const { salaryMin, salaryMax } = parseSalaryRange(job.salary);

    // Deterministic spread: 3 expired, 6 closing soon (2-5 days), rest open (14-60 days)
    let deadline;
    if (i < 3) {
      deadline = offsetDateIso(-(3 + i));
    } else if (i < 9) {
      deadline = offsetDateIso(2 + (i - 3));
    } else {
      deadline = offsetDateIso(14 + ((i * 7) % 47));
    }

    const createdAt =
      job.createdAt instanceof Date
        ? job.createdAt
        : new Date(now - (realJobs.length - i) * 3600 * 1000 * 8);

    const views =
      typeof job.views === "number" && job.views > 0
        ? job.views
        : 24 + ((i * 37) % 210);

    await jobsCol.updateOne(
      { _id: job._id },
      {
        $set: {
          jobType: normalizedType,
          workMode,
          salaryMin,
          salaryMax,
          deadline,
          status: "open",
          views,
          featuredJob: Boolean(job.featuredJob),
          createdAt,
          updatedAt: new Date(),
        },
      }
    );
    updatedCount += 1;
  }
  console.log(`Normalized ${updatedCount} real job documents.`);

  // 4. Ensure indexes
  await ensureIndexes(db);
  console.log("MongoDB indexes ensured.");

  // 5. Upsert demo accounts (recruiter & candidate)
  const usersCol = db.collection("users");
  const demoAccounts = [
    {
      name: "Demo Recruiter",
      email: "recruiter@jobfinder.demo",
      password: process.env.DEMO_RECRUITER_PASSWORD || "Recruiter@2026!",
      role: "recruiter",
      company: "Job Finder Talent Team",
      headline: "Talent Acquisition Lead",
      phone: "+1-555-0140",
      skills: ["Hiring", "Technical Recruiting", "ATS Management"],
    },
    {
      name: "Demo Candidate",
      email: "candidate@jobfinder.demo",
      password: process.env.DEMO_CANDIDATE_PASSWORD || "Candidate@2026!",
      role: "candidate",
      company: "",
      headline: "Full Stack JavaScript Developer",
      phone: "+1-555-0199",
      skills: ["React", "Node.js", "MongoDB", "Tailwind CSS", "TypeScript"],
    },
  ];

  const userIds = {};
  for (const acc of demoAccounts) {
    const passwordHash = await hashPassword(acc.password);
    const existing = await usersCol.findOne({ email: acc.email });
    if (existing) {
      await usersCol.updateOne(
        { _id: existing._id },
        {
          $set: {
            name: acc.name,
            role: acc.role,
            passwordHash,
            company: acc.company,
            headline: acc.headline,
            phone: acc.phone,
            skills: acc.skills,
            updatedAt: new Date(),
          },
        }
      );
      userIds[acc.role] = String(existing._id);
    } else {
      const inserted = await usersCol.insertOne({
        name: acc.name,
        email: acc.email,
        passwordHash,
        role: acc.role,
        company: acc.company,
        headline: acc.headline,
        phone: acc.phone,
        skills: acc.skills,
        createdAt: new Date(),
      });
      userIds[acc.role] = String(inserted.insertedId);
    }
  }
  console.log("Demo recruiter and candidate accounts ensured.");

  // 6. Seed 3 realistic demo applications only if applications collection is empty
  const appsCol = db.collection("applications");
  const existingApps = await appsCol.countDocuments();
  if (existingApps === 0 && realJobs.length >= 6) {
    const pick = [realJobs[realJobs.length - 1], realJobs[realJobs.length - 2], realJobs[realJobs.length - 3]];
    const statuses = ["Shortlisted", "Interview", "Pending"];
    const scores = [88, 76, 69];

    const seedApps = pick.map((job, idx) => {
      const appliedAt = new Date(now - (idx * 2 + 1) * 86400000);
      const status = statuses[idx];
      const history = [
        {
          status: "Pending",
          note: "Application submitted.",
          changedAt: appliedAt,
          changedBy: userIds.candidate,
        },
      ];
      if (status !== "Pending") {
        history.push({
          status,
          note:
            status === "Shortlisted"
              ? "Strong full-stack project portfolio — moving forward!"
              : "Technical interview scheduled for next week.",
          changedAt: new Date(appliedAt.getTime() + 12 * 3600 * 1000),
          changedBy: userIds.recruiter,
        });
      }

      return {
        jobId: String(job._id),
        userId: userIds.candidate,
        name: "Demo Candidate",
        email: "candidate@jobfinder.demo",
        phone: "+1-555-0199",
        jobTitle: job.jobTitle,
        companyName: job.companyName,
        yourself:
          "Full-stack developer experienced in React, Node.js, MongoDB, and building responsive web applications.",
        coverLetter: `Dear ${job.companyName} Hiring Team,\n\nI am excited to apply for the ${job.jobTitle} position. My background in modern JavaScript development and scalable API design aligns closely with your requirements.\n\nBest regards,\nDemo Candidate`,
        aiMatchScore: scores[idx],
        resumeFilename: "Demo_Candidate_CV.pdf",
        resumeSizeBytes: 0,
        resumeStorage: null,
        resumePathname: null,
        status,
        recruiterNotes:
          status === "Shortlisted"
            ? "Strong full-stack project portfolio."
            : status === "Interview"
              ? "Technical interview scheduled."
              : "",
        statusHistory: history,
        appliedAt,
        updatedAt: history[history.length - 1].changedAt,
      };
    });

    await appsCol.insertMany(seedApps);
    console.log(`Seeded ${seedApps.length} demo applications.`);
  } else {
    console.log(`Skipped demo applications seed (${existingApps} already exist).`);
  }

  console.log("Final job count:", await jobsCol.countDocuments());
  console.log("Final category count:", await db.collection("categoryList").countDocuments());
  console.log("Final applications count:", await appsCol.countDocuments());
  console.log("Final users count:", await usersCol.countDocuments());

  await closeDb();
}

main().catch(async (err) => {
  console.error("Cleanup & seed failed:", err);
  await closeDb();
  process.exit(1);
});
