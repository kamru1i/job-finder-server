import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../index.js";
import { hashPassword, signToken, verifyPassword, verifyToken } from "../src/services/auth.js";
import {
  computeDeadlineMeta,
  inferWorkMode,
  parsePdfDataUrl,
  parseSalaryRange,
  sanitizeFilename,
  slugifyCompany,
} from "../src/utils/validation.js";

describe("Validation utilities", () => {
  it("parses annual and hourly salary ranges", () => {
    expect(parseSalaryRange("$90,000 - $120,000 annually")).toEqual({
      salaryMin: 90000,
      salaryMax: 120000,
    });
    expect(parseSalaryRange("$40 - $60 per hour")).toEqual({
      salaryMin: 83200,
      salaryMax: 124800,
    });
    expect(parseSalaryRange("Negotiable")).toEqual({
      salaryMin: null,
      salaryMax: null,
    });
  });

  it("computes deadline status accurately", () => {
    const fixedNow = new Date("2026-12-30T12:00:00Z");
    expect(computeDeadlineMeta("2026-12-25", fixedNow)).toMatchObject({
      isExpired: true,
      isClosingSoon: false,
      daysRemaining: -5,
    });
    expect(computeDeadlineMeta("2027-01-03", fixedNow)).toMatchObject({
      isExpired: false,
      isClosingSoon: true,
      daysRemaining: 4,
    });
    expect(computeDeadlineMeta("2027-02-15", fixedNow)).toMatchObject({
      isExpired: false,
      isClosingSoon: false,
    });
  });

  it("infers work mode and company slug", () => {
    expect(inferWorkMode("Remote")).toBe("Remote");
    expect(inferWorkMode("London, UK (Hybrid)")).toBe("Hybrid");
    expect(inferWorkMode("New York, NY")).toBe("On-site");
    expect(slugifyCompany("Tech Innovators Inc.")).toBe("tech-innovators-inc");
  });

  it("validates PDF data URLs and blocks path/LFI payloads", () => {
    expect(() => parsePdfDataUrl("/etc/passwd")).toThrow();
    expect(() => parsePdfDataUrl("https://evil.com/cv.pdf")).toThrow();
    const fakeBase64 = Buffer.from("not a pdf").toString("base64");
    expect(() =>
      parsePdfDataUrl(`data:application/pdf;base64,${fakeBase64}`)
    ).toThrow(/not a valid PDF/i);

    const validPdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF");
    const validUrl = `data:application/pdf;base64,${validPdf.toString("base64")}`;
    expect(parsePdfDataUrl(validUrl).subarray(0, 5).toString("ascii")).toBe(
      "%PDF-"
    );
  });

  it("sanitizes attachment filenames safely", () => {
    expect(sanitizeFilename("John / ../Doe*")).toBe("John_Doe_CV.pdf");
    expect(sanitizeFilename("")).toBe("Applicant_CV.pdf");
  });
});

describe("Auth service", () => {
  it("hashes and verifies passwords with scrypt", async () => {
    const hash = await hashPassword("Secret@123");
    expect(hash).toContain(":");
    expect(await verifyPassword("Secret@123", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("signs and verifies JWT tokens", async () => {
    const token = await signToken({
      _id: "507f1f77bcf86cd799439011",
      email: "user@example.com",
      name: "Test User",
      role: "recruiter",
    });
    const decoded = await verifyToken(token);
    expect(decoded.email).toBe("user@example.com");
    expect(decoded.role).toBe("recruiter");
  });
});

describe("HTTP API guards & routing", () => {
  it("serves root status message", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.text).toContain("Job Finder Server Site is running");
  });

  it("returns 404 JSON for unknown routes", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Route not found" });
  });

  it("protects recruiter and authenticated routes with 401", async () => {
    const addJob = await request(app).post("/api/jobs").send({});
    expect(addJob.status).toBe(401);

    const analytics = await request(app).get("/api/analytics");
    expect(analytics.status).toBe(401);

    const schedule = await request(app).post("/api/schedules/job-alerts");
    expect(schedule.status).toBe(401);
  });

  it("rejects invalid job IDs and malformed emails with 400", async () => {
    const badJob = await request(app).get("/jobs/not-a-valid-id");
    expect(badJob.status).toBe(400);

    const badEmail = await request(app)
      .post("/addEmail")
      .send({ email: "not-an-email" });
    expect(badEmail.status).toBe(400);
  });

  it("forbids candidate tokens on recruiter-only routes", async () => {
    const candidateToken = await signToken({
      _id: "507f1f77bcf86cd799439012",
      email: "cand@example.com",
      name: "Cand",
      role: "candidate",
    });
    const res = await request(app)
      .get("/api/analytics")
      .set("Authorization", `Bearer ${candidateToken}`);
    expect(res.status).toBe(403);
  });
});
