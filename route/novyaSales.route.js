import express from "express";
import * as s from "../controller/novyaSales.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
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
