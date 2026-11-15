import express from "express";
import * as o from "../controller/novyaOps.controller.js";
import * as l from "../controller/novyaLive.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
const r = express.Router();
r.use((req, res, next) => {
  const domain = req.path.split("/")[1];
  if (!["approvals", "workflows", "live"].includes(domain)) return next();
  const capability = req.method === "GET" ? "read" : domain === "workflows" && req.path.startsWith("/workflows/templates") ? "administer" : /\/decision$|\/bulk$/.test(req.path) ? "approve" : "write";
  return requirePermission(`${domain}.${capability}`)(req, res, next);
});

// Approvals
r.get("/approvals", o.listApprovals);
r.get("/approvals/overview", o.approvalOverview);
r.post("/approvals", o.createApprovalReq);
r.post("/approvals/bulk", o.bulkDecide);
r.get("/approvals/:id", o.getApproval);
r.post("/approvals/:id/decision", o.decide);
r.post("/approvals/:id/ask-kora", o.askKoraAboutApproval);

// Tasks
r.get("/tasks", o.taskList);
r.get("/tasks/mine", o.myTasks);
r.get("/tasks/team", o.teamTasks);
r.post("/tasks", o.taskCreate);
r.get("/tasks/:id", o.taskGet);
r.patch("/tasks/:id", o.taskUpdate);
r.delete("/tasks/:id", o.taskDelete);
r.post("/tasks/:id/comments", o.addTaskComment);

// Workflows
r.get("/workflows/library", o.listTemplates);
r.get("/workflows/insights", o.workflowInsights);
r.post("/workflows/templates", o.templateCrud.create);
r.patch("/workflows/templates/:id", o.templateCrud.update);
r.delete("/workflows/templates/:id", o.templateCrud.remove);
r.get("/workflows/runs", o.listRuns);
r.post("/workflows/runs", o.startRun);
r.get("/workflows/runs/:id", o.getRun);
r.patch("/workflows/runs/:id", o.updateRun);
r.post("/workflows/runs/:id/confirm", o.confirmRun);
r.post("/workflows/runs/:id/cancel", o.cancelRun);

// Live view
r.get("/live/overview", l.liveOverview);
r.get("/live/events", l.listEvents);
r.get("/live/sessions", l.listSessions);
r.post("/live/sessions", l.createSession);
r.get("/live/sessions/:id", l.getSession);
r.post("/live/sessions/:id/intervene", l.intervene);
r.post("/live/sessions/:id/transcript", l.postTranscript);
r.get("/live/channels", l.channelOverview);
r.get("/live/channels/:channel", l.channelDetail);
r.get("/live/organizations", l.organizationsLive);
r.get("/live/organizations/:id", l.organizationLiveDetail);
export default r;
