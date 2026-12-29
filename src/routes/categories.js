import { Router } from "express";
import { getDb } from "../config/db.js";

const router = Router();

router.get("/categoryList", async (_req, res) => {
  const db = await getDb();

  const [categories, counts] = await Promise.all([
    db.collection("categoryList").find().toArray(),
    db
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
            _id: "$jobCategory",
            jobCount: { $sum: 1 },
          },
        },
      ])
      .toArray(),
  ]);

  const countMap = new Map(counts.map((item) => [item._id, item.jobCount]));

  const enriched = categories.map((category) => ({
    ...category,
    jobCount: countMap.get(category.categoryName) ?? 0,
  }));

  res.json(enriched);
});

export default router;
