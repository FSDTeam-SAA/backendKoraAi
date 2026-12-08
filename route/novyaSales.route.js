import express from "express";
import * as s from "../controller/novyaSales.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
import { ok, assertId, paginate, logAudit } from "../utils/novyaHelpers.js";
import { NvSalesRequest } from "../model/salesExperience.model.js";
import { createNotifications } from "../utils/notification.service.js";
const r = express.Router();
r.use((req,res,next)=>requirePermission(req.method==='GET'?'sales.read':'sales.write')(req,res,next));

r.get("/overview", s.salesOverview);
r.get("/forecast", s.forecast);
r.get("/pipeline", s.pipeline);
r.post("/pipeline/move/:id", s.moveLead);

r.get("/leads", s.leadList);
r.get("/leads/:id", s.leadRecord);
r.patch("/leads/:id", s.leadUpdate);
r.post("/leads/:id/activity", s.leadAddActivity);
r.post("/leads/:id/kora-summary", s.leadKoraSummary);
r.get("/offers", s.offerCrud.list);
r.post("/offers", s.offerCrud.create);
r.patch("/offers/:id", s.offerCrud.update);

r.get("/partners", s.partnerList);
r.get("/partners/:id", s.partnerRecord);
r.get("/partners/:id/leads", s.partnerAssignedLeads);
r.post("/partners/:id/payout-draft", requirePermission("finance.payouts.manage"), s.draftPayout);
r.post("/payouts/:id/submit", requirePermission("finance.payouts.manage"), s.submitPayoutForApproval);

// Requests partners raise from the Sales dashboard (support, privacy, commission, coaching).
r.get("/partner-requests", catchAsync(async (req, res) => {
  const filter = {}; for (const key of ["status", "kind"]) if (typeof req.query[key] === "string" && req.query[key]) filter[key] = req.query[key];
  const { data, meta } = await paginate(NvSalesRequest, filter, req.query, { populate: [{ path: "owner_id", select: "name email" }] });
  ok(res, data, "Partner requests", { meta });
}));
r.get("/partner-requests/:id", catchAsync(async (req, res) => {
  assertId(req.params.id); const row = await NvSalesRequest.findById(req.params.id).populate("owner_id", "name email").lean();
  if (!row) throw new AppError(404, "Request not found"); ok(res, row, "Partner request");
}));
r.patch("/partner-requests/:id", catchAsync(async (req, res) => {
  assertId(req.params.id); const status = req.body.status;
  if (!["in_review", "resolved", "closed"].includes(status)) throw new AppError(400, "Status must be in_review, resolved or closed");
  const before = await NvSalesRequest.findById(req.params.id).lean(); if (!before) throw new AppError(404, "Request not found");
  const row = await NvSalesRequest.findByIdAndUpdate(req.params.id, { $set: { status } }, { returnDocument: "after" }).populate("owner_id", "name email");
  await logAudit(req, { action: "Partner request " + status.replace("_", " "), category: "data", entityType: "NvSalesRequest", entityId: row._id, entityName: row.title, before: { status: before.status }, after: { status } });
  await createNotifications({ recipient: before.owner_id, sender: req.user._id, type: "system", title: "Request " + status.replace("_", " "), body: row.title, link: "/requests" }).catch(() => null);
  ok(res, row, "Partner request updated");
}));

r.get("/territories", s.territoryCrud.list);
r.get("/territories/overlaps", s.territoryOverlaps);
r.post("/territories", s.territoryCrud.create);
r.get("/territories/:id", s.territoryDetail);
r.patch("/territories/:id", s.territoryCrud.update);
r.delete("/territories/:id", s.territoryCrud.remove);

r.get("/commission-rules", s.ruleList);
r.post("/commission-rules", requirePermission("finance.commission.manage"), s.ruleCreate);
r.get("/commission-rules/:id", s.ruleGet);
r.put("/commission-rules/:id", requirePermission("finance.commission.manage"), s.ruleUpdate);
r.delete("/commission-rules/:id", requirePermission("finance.commission.manage"), s.ruleDelete);
r.post("/commission-rules/:id/duplicate", requirePermission("finance.commission.manage"), s.ruleDuplicate);
r.post("/commission-rules/:id/calculate", s.ruleCalculate);
r.get("/commission-rules/:id/versions", s.ruleVersions);
r.post("/commission-rules/:id/assign", requirePermission("finance.commission.manage"), s.ruleAssign);
r.delete("/commission-rules/:id/assign/:partnerId", requirePermission("finance.commission.manage"), s.ruleUnassign);
r.post("/commission-rules/:id/exceptions", requirePermission("finance.commission.manage"), s.ruleAddException);
r.delete("/commission-rules/:id/exceptions/:exceptionId", requirePermission("finance.commission.manage"), s.ruleRemoveException);
export default r;
