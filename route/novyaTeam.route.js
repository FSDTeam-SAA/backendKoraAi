import express from "express";
import * as t from "../controller/novyaTeam.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
import upload from "../middleware/novyaUpload.middleware.js";
import hrAssignments from './hrAssignments.route.js';
const r = express.Router();
r.use('/people-assignments',hrAssignments);
r.use((req, res, next) => req.method === "GET" && req.path!=="/assignees" ? requirePermission("team.read")(req, res, next) : next());
r.get("/assignees",t.staffAssignees);

r.get("/overview", t.teamOverview);
r.get("/members", t.memberList);
r.post("/members", requirePermission("team.write"), t.memberCreate);
r.post("/members/invite", requirePermission("team.write"), requirePermission("team.access"), t.memberInvite);
r.get("/members/:id", t.memberGet);
r.post("/members/:id/documents",requirePermission("team.write"),upload.single("file"),t.memberUploadDocument);
r.patch("/members/:id", requirePermission("team.write"), t.memberUpdate);
r.delete("/members/:id", requirePermission("team.write"), t.memberDelete);
r.post("/members/:id/offboard", requirePermission("team.write"), t.memberOffboard);
r.post("/members/:id/access", requirePermission("team.access"), t.memberRevokeAccess);

r.get("/departments", t.deptList);
r.post("/departments", requirePermission("team.write"), t.deptCreate);
r.get("/departments/:id", t.deptGet);
r.patch("/departments/:id", requirePermission("team.write"), t.deptUpdate);
r.delete("/departments/:id", requirePermission("team.write"), t.deptDelete);

r.get("/roles", t.roleList);
r.post("/roles", requirePermission("team.access"), t.roleCreate);
r.get("/roles/:id", t.roleGet);
r.patch("/roles/:id", requirePermission("team.access"), t.roleUpdate);
r.delete("/roles/:id", requirePermission("team.access"), t.roleDelete);
r.get("/roles/:id/members", t.roleMembers);

r.get("/time-off", t.timeOffList);
r.get("/time-off/calendar", t.absenceCalendar);
r.get("/time-off/:id", t.timeOffGet);
r.post("/time-off", requirePermission("team.write"), t.timeOffCreate);
r.post("/time-off/:id/decision", requirePermission("team.write"), t.timeOffDecide);

r.get("/performance", t.performanceOverview);
r.get("/reviews", t.reviewCrud.list);
r.post("/reviews", requirePermission("team.write"), t.reviewCrud.create);
r.get("/reviews/:id", t.reviewCrud.get);
r.patch("/reviews/:id", requirePermission("team.write"), t.reviewCrud.update);

r.get("/recruiting/board", t.recruitingBoard);
r.get("/jobs", t.jobCrud.list);
r.get("/jobs/:id", t.jobCrud.get);
r.post("/jobs", requirePermission("team.write"), t.jobCrud.create);
r.patch("/jobs/:id", requirePermission("team.write"), t.jobCrud.update);
r.delete("/jobs/:id", requirePermission("team.write"), t.jobCrud.remove);
r.get("/candidates", t.candidateCrud.list);
r.post("/candidates", requirePermission("team.write"), t.candidateCrud.create);
r.get("/candidates/:id", t.candidateCrud.get);
r.patch("/candidates/:id", requirePermission("team.write"), t.candidateCrud.update);
r.post("/candidates/:id/move", requirePermission("team.write"), t.candidateMove);
r.post("/candidates/:id/notes", requirePermission("team.write"), t.candidateNote);
r.post("/candidates/:id/interviews",requirePermission("team.write"),t.candidateInterview);

r.get("/onboarding", t.onboardingList);
r.get("/onboarding/overview",t.onboardingOverview);
r.get("/onboarding/:id", t.onboardingGet);
r.patch("/onboarding/:id/tasks/:taskId", requirePermission("team.write"), t.onboardingTask);
export default r;
