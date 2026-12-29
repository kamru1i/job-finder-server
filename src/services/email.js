import nodemailer from "nodemailer";

let mailTransporter = null;

export function isEmailConfigured() {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_PASS);
}

function getTransporter() {
  if (mailTransporter) {
    return mailTransporter;
  }
  if (!isEmailConfigured()) {
    return null;
  }

  mailTransporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_PASS,
    },
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  return mailTransporter;
}

async function safeSend(mailOptions) {
  const transporter = getTransporter();
  if (!transporter) {
    return { sent: false, reason: "Email credentials are not configured." };
  }
  try {
    await transporter.sendMail(mailOptions);
    return { sent: true };
  } catch (err) {
    console.error("Email delivery failed:", err.message);
    return { sent: false, reason: err.message };
  }
}

export async function sendNewApplicationEmail({
  name,
  email,
  phone,
  jobTitle,
  companyName,
  yourself,
  coverLetter,
  pdfBuffer,
  filename,
}) {
  const textParts = [
    "A new job application has been submitted on Job Finder:",
    "",
    `Name: ${name}`,
    `Email: ${email}`,
    `Phone: ${phone}`,
    `Job Title: ${jobTitle}`,
    `Company Name: ${companyName}`,
    "",
    "About Candidate:",
    yourself,
  ];

  if (coverLetter) {
    textParts.push("", "Cover Letter:", coverLetter);
  }

  return safeSend({
    from: process.env.GMAIL_USER,
    replyTo: email,
    to: process.env.GMAIL_USER,
    subject: `New Application for ${jobTitle} at ${companyName}`,
    text: textParts.join("\n"),
    attachments: pdfBuffer
      ? [
          {
            filename,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ]
      : [],
  });
}

export async function sendApplicationStatusEmail({
  to,
  candidateName,
  jobTitle,
  companyName,
  status,
  note,
}) {
  const lines = [
    `Hi ${candidateName},`,
    "",
    `Your application status for "${jobTitle}" at ${companyName} has been updated to: ${status}.`,
  ];

  if (note) {
    lines.push("", `Message from the hiring team:\n${note}`);
  }

  lines.push("", "Best regards,", "Job Finder Team");

  return safeSend({
    from: process.env.GMAIL_USER,
    to,
    subject: `Application Update: ${jobTitle} at ${companyName} — ${status}`,
    text: lines.join("\n"),
  });
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendJobAlertDigestEmail({ to, jobs, frequency }) {
  const appUrl = (
    process.env.CLIENT_APP_URL || "https://job-finder-one-xi.vercel.app"
  ).replace(/\/+$/, "");

  const itemsHtml = jobs
    .map(
      (job) => `
      <li style="margin-bottom:14px;padding:12px;border:1px solid #d1fae5;border-radius:8px;">
        <strong>${escapeHtml(job.jobTitle)}</strong> — ${escapeHtml(job.companyName)}<br/>
        <span style="color:#4b5563;font-size:13px;">
          ${escapeHtml(job.jobCategory)} | ${escapeHtml(job.workMode || "On-site")} | ${escapeHtml(job.jobLocation)} | ${escapeHtml(job.salary)}
        </span><br/>
        <a href="${appUrl}/jobDetails/${encodeURIComponent(String(job._id))}" style="color:#2f8557;font-size:13px;">View Job &amp; Apply →</a>
      </li>`
    )
    .join("");

  const textList = jobs
    .map(
      (job) =>
        `- ${job.jobTitle} at ${job.companyName} (${job.jobLocation}, ${job.salary}): ${appUrl}/jobDetails/${job._id}`
    )
    .join("\n");

  return safeSend({
    from: process.env.GMAIL_USER,
    to,
    subject: `Your ${frequency} Job Finder Alert (${jobs.length} new role${jobs.length === 1 ? "" : "s"})`,
    text: `Here are the latest matching opportunities on Job Finder:\n\n${textList}\n\nVisit ${appUrl}/allJobs to explore all openings.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#111827;">
        <h2 style="color:#2f8557;">Your ${escapeHtml(frequency)} Job Finder Alert</h2>
        <p>We found <strong>${jobs.length}</strong> matching role${jobs.length === 1 ? "" : "s"} for you:</p>
        <ul style="list-style:none;padding:0;">${itemsHtml}</ul>
        <p style="font-size:12px;color:#6b7280;">Manage your alerts anytime from your Job Finder dashboard.</p>
      </div>`,
  });
}
