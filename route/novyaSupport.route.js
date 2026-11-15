import express from "express";
import * as s from "../controller/novyaSupport.controller.js";
import {requirePermission} from '../utils/novyaPermissions.js';
const r = express.Router();
r.use((req,res,next)=>requirePermission(req.method==='GET'?'support.read':'support.write')(req,res,next));

r.get("/overview", s.supportOverview);
r.get("/analytics", s.supportAnalytics);
r.post("/scan", s.supportScan);

r.get("/conversations", s.convList);
r.post("/conversations", s.convCreate);
r.get("/conversations/:id", s.convGet);
r.patch("/conversations/:id", s.convUpdate);
r.post("/conversations/:id/reply", s.convReply);
r.post("/conversations/:id/kora", s.convKora);
r.post("/conversations/:id/auto-review", s.autoReview);

r.get("/escalations", s.escalationList);
r.post("/escalations", s.escalate);
r.get("/escalations/:id", s.escalationGet);
r.post("/escalations/:id/timeline", s.escalationTimeline);
r.post("/escalations/:id/reassign", s.escalationReassign);
r.post("/escalations/:id/open-approval", s.escalationOpenApproval);
r.post("/escalations/:id/return", s.escalationReturn);

r.get("/queues", s.queueList);
r.post("/queues", s.queueCreate);
r.post("/queues/test-routing", s.queueTestRouting);
r.get("/queues/:id", s.queueGet);
r.get("/queues/:id/items", s.queueDetail);
r.patch("/queues/:id", s.queueUpdate);
r.delete("/queues/:id", s.queueDelete);

r.get("/quality/overview", s.slaOverview);
r.get("/quality/reviews", s.reviewCrud.list);
r.post("/quality/reviews", s.reviewCrud.create);
r.get("/quality/reviews/:id", s.reviewCrud.get);
r.patch("/quality/reviews/:id", s.reviewCrud.update);

r.get("/help-center/overview", s.helpCenterOverview);
r.get("/help-center/articles", s.articleList);
r.post("/help-center/articles", s.articleCreate);
r.post("/help-center/articles/draft", s.articleDraftWithKora);
r.get("/help-center/articles/:id", s.articleGet);
r.patch("/help-center/articles/:id", s.articleUpdate);
r.delete("/help-center/articles/:id", s.articleDelete);
r.post("/help-center/articles/:id/feedback", s.articleFeedback);
r.get("/help-center/gaps", s.gapList);
r.post("/help-center/gaps", s.gapRecord);
r.patch("/help-center/gaps/:id", s.gapUpdate);
export default r;
