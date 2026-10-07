import express from "express";
import * as t from "../controller/novyaTeam.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
const r = express.Router();

r.get("/overview", t.teamOverview);
r.get("/members", t.memberList);
r.post("/members", requirePermission("team.write"), t.memberCreate);
r.post("/members/invite", requirePermission("team.write"), t.memberInvite);
r.get("/members/:id", t.memberGet);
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
r.post("/time-off", t.timeOffCreate);
r.post("/time-off/:id/decision", requirePermission("team.write"), t.timeOffDecide);

r.get("/performance", t.performanceOverview);
r.get("/reviews", t.reviewCrud.list);
r.post("/reviews", t.reviewCrud.create);
r.get("/reviews/:id", t.reviewCrud.get);
r.patch("/reviews/:id", t.reviewCrud.update);

r.get("/recruiting/board", t.recruitingBoard);
r.get("/jobs", t.jobCrud.list);
r.post("/jobs", t.jobCrud.create);
r.patch("/jobs/:id", t.jobCrud.update);
r.delete("/jobs/:id", t.jobCrud.remove);
r.get("/candidates", t.candidateCrud.list);
r.post("/candidates", t.candidateCrud.create);
r.get("/candidates/:id", t.candidateCrud.get);
r.patch("/candidates/:id", t.candidateCrud.update);
r.post("/candidates/:id/move", t.candidateMove);
r.post("/candidates/:id/notes", t.candidateNote);

r.get("/onboarding", t.onboardingList);
r.patch("/onboarding/:id/tasks/:taskId", t.onboardingTask);
export default r;
