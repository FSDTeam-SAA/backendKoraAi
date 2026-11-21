import express from "express";
import { NvArticle } from "../model/novyaSupport.model.js";
import { NvPeopleHelpFeedback } from "../model/hrExperience.model.js";
import { assertId } from "../utils/novyaHelpers.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
const r = express.Router(),
  w = catchAsync,
  ok = (res, data) => res.json({ success: true, data });
const published = { audience: "hr", status: "published", tags: "product-help" };
r.get(
  "/help/articles",
  w(async (req, res) =>
    ok(
      res,
      await NvArticle.find(published)
        .select(
          "title summary category version author_id publishedAt updatedAt",
        )
        .sort({ updatedAt: -1 })
        .limit(200)
        .lean(),
    ),
  ),
);
r.get(
  "/help/articles/:id",
  w(async (req, res) => {
    assertId(req.params.id);
    const a = await NvArticle.findOne({ _id: req.params.id, ...published })
      .select(
        "title summary body category version author_id publishedAt updatedAt",
      )
      .populate("author_id", "name")
      .lean();
    if (!a)
      throw new AppError(404, "Published HR product-help article not found");
    ok(res, a);
  }),
);
r.post(
  "/help/articles/:id/feedback",
  w(async (req, res) => {
    assertId(req.params.id);
    if (typeof req.body.helpful !== "boolean")
      throw new AppError(400, "Helpful must be true or false");
    if (!(await NvArticle.exists({ _id: req.params.id, ...published })))
      throw new AppError(404, "Published HR help article not found");
    ok(
      res,
      await NvPeopleHelpFeedback.findOneAndUpdate(
        { owner_id: req.user._id, article_id: req.params.id },
        { $set: { helpful: req.body.helpful } },
        { upsert: true, returnDocument: "after" },
      ),
    );
  }),
);
export default r;
