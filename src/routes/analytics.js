import { Router } from "express";
import { getDb } from "../config/db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();

router.get(
  "/api/analytics",
  requireAuth,
  requireRole("recruiter"),
  async (_req, res) => {
    const db = await getDb();
    const jobsCol = db.collection("jobs");
    const appsCol = db.collection("applications");

    const fourteenDaysAgo = new Date();
    fourteenDaysAgo.setUTCDate(fourteenDaysAgo.getUTCDate() - 13);
    fourteenDaysAgo.setUTCHours(0, 0, 0, 0);

    const [
      jobStats,
      jobsByCategory,
      topViewedJobs,
      totalApplications,
      applicationsByStatus,
      trendRaw,
      totalSubscribers,
      totalAlerts,
    ] = await Promise.all([
      jobsCol
        .aggregate([
          { $match: { jobTitle: { $exists: true, $ne: "" } } },
          {
            $group: {
              _id: null,
              totalJobs: { $sum: 1 },
              openJobs: {
                $sum: {
                  $cond: [
                    {
                      $or: [
                        { $eq: ["$status", "open"] },
                        { $not: ["$status"] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              closedJobs: {
                $sum: { $cond: [{ $eq: ["$status", "closed"] }, 1, 0] },
              },
              draftJobs: {
                $sum: { $cond: [{ $eq: ["$status", "draft"] }, 1, 0] },
              },
              totalViews: { $sum: { $ifNull: ["$views", 0] } },
            },
          },
        ])
        .toArray(),
      jobsCol
        .aggregate([
          { $match: { jobTitle: { $exists: true, $ne: "" } } },
          {
            $group: {
              _id: "$jobCategory",
              jobs: { $sum: 1 },
              views: { $sum: { $ifNull: ["$views", 0] } },
            },
          },
          { $sort: { jobs: -1 } },
        ])
        .toArray(),
      jobsCol
        .find(
          { jobTitle: { $exists: true, $ne: "" } },
          {
            projection: {
              jobTitle: 1,
              companyName: 1,
              jobCategory: 1,
              views: 1,
              status: 1,
            },
          }
        )
        .sort({ views: -1 })
        .limit(6)
        .toArray(),
      appsCol.countDocuments(),
      appsCol
        .aggregate([
          {
            $group: {
              _id: { $ifNull: ["$status", "Pending"] },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      appsCol
        .aggregate([
          { $match: { appliedAt: { $gte: fourteenDaysAgo } } },
          {
            $group: {
              _id: {
                $dateToString: { format: "%Y-%m-%d", date: "$appliedAt" },
              },
              applications: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      db.collection("candidateEmail").countDocuments(),
      db.collection("jobAlerts").countDocuments({ active: true }),
    ]);

    const summary = jobStats[0] || {
      totalJobs: 0,
      openJobs: 0,
      closedJobs: 0,
      draftJobs: 0,
      totalViews: 0,
    };

    const conversionRate =
      summary.totalViews > 0
        ? Number(((totalApplications / summary.totalViews) * 100).toFixed(2))
        : 0;

    // Fill all 14 days so the chart has no missing dates
    const trendMap = new Map(trendRaw.map((row) => [row._id, row.applications]));
    const applicationsTrend = [];
    for (let i = 0; i < 14; i += 1) {
      const date = new Date(fourteenDaysAgo);
      date.setUTCDate(fourteenDaysAgo.getUTCDate() + i);
      const isoDay = date.toISOString().slice(0, 10);
      applicationsTrend.push({
        date: isoDay.slice(5),
        fullDate: isoDay,
        applications: trendMap.get(isoDay) || 0,
      });
    }

    const appCountsByJob = await appsCol
      .aggregate([
        { $match: { jobId: { $ne: null } } },
        { $group: { _id: "$jobId", count: { $sum: 1 } } },
      ])
      .toArray();
    const jobAppMap = new Map(appCountsByJob.map((r) => [r._id, r.count]));

    const statusOrder = ["Pending", "Shortlisted", "Interview", "Hired", "Rejected"];
    const statusMap = new Map(applicationsByStatus.map((r) => [r._id, r.count]));

    res.json({
      kpis: {
        totalJobs: summary.totalJobs,
        openJobs: summary.openJobs,
        closedJobs: summary.closedJobs,
        draftJobs: summary.draftJobs,
        totalViews: summary.totalViews,
        totalApplications,
        totalSubscribers,
        totalAlerts,
        conversionRate,
      },
      jobsByCategory: jobsByCategory.map((item) => ({
        category: item._id || "Other",
        jobs: item.jobs,
        views: item.views,
      })),
      applicationsByStatus: statusOrder.map((status) => ({
        status,
        count: statusMap.get(status) || 0,
      })),
      applicationsTrend,
      topViewedJobs: topViewedJobs.map((job) => ({
        _id: String(job._id),
        jobTitle: job.jobTitle,
        companyName: job.companyName,
        jobCategory: job.jobCategory,
        views: Number(job.views || 0),
        applications: jobAppMap.get(String(job._id)) || 0,
        status: job.status || "open",
      })),
    });
  }
);

export default router;
