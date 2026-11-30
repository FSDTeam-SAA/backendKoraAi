import express from "express";
import upload from "../middleware/novyaUpload.middleware.js";
import * as k from "../controller/novyaKora.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
const r = express.Router();
r.use((req,res,next)=>{
  if (/\/actions\/[^/]+\/decision$/.test(req.path)) return next();
  return requirePermission(req.method === "GET" ? "kora.read" : req.method === "DELETE" ? "kora.administer" : "kora.write")(req,res,next);
});

r.post("/chat", k.chat);
r.get("/summary", k.workspaceSummary);
r.get("/share-targets", k.conversationShareTargets);
r.get("/conversations", k.listConversations);
r.get("/conversations/:id", k.getConversation);
r.patch("/conversations/:id", k.updateConversation);
r.post("/conversations/:id/share", k.shareConversation);
r.delete("/conversations/:id", k.deleteConversation);

r.get("/folders", k.listFolders);
r.post("/folders", k.createFolder);
r.get("/folders/:id", k.getFolderDetail);
r.patch("/folders/:id", k.updateFolder);
r.delete("/folders/:id", k.deleteFolder);

r.get("/investigations", k.investigationCrud.list);
r.post("/investigations", k.startInvestigation);
r.get("/investigations/:id", k.getInvestigation);
r.patch("/investigations/:id", k.investigationCrud.update);
r.post("/investigations/:id/follow-up", k.investigationFollowUp);
r.post("/investigations/:id/watch", k.toggleWatchInvestigation);
r.post("/investigations/:id/complete", k.completeInvestigation);

r.get("/cases", k.caseCrud.list);
r.get("/cases/:id", k.caseCrud.get);
r.patch("/cases/:id", k.caseCrud.update);

r.get("/actions", k.actionCrud.list);
r.get("/actions/summary", k.actionsSummary);
r.post("/actions", k.proposeAction);
r.get("/actions/:id", k.actionCrud.get);
r.post("/actions/:id/decision", requirePermission("approvals.approve"), k.decideAction);

r.get("/brain", k.brainOverview);
r.get("/brain/knowledge", k.listKnowledge);
r.post("/brain/knowledge", requirePermission("kora.brain.write"), k.addKnowledge);
r.get("/brain/knowledge/:id", k.getKnowledge);
r.patch("/brain/knowledge/:id", requirePermission("kora.brain.write"), k.updateKnowledge);
r.delete("/brain/knowledge/:id", requirePermission("kora.brain.write"), k.deleteKnowledge);
r.get("/brain/sources", k.listKnowledgeSources);
r.post("/brain/sources/manual",requirePermission("kora.brain.write"),k.addManualSource);
r.post("/brain/sources/url", requirePermission("kora.brain.write"), k.addUrlSource);
r.post("/brain/import", requirePermission("kora.brain.write"), upload.single("file"), k.importKnowledge);
r.post("/brain/suggest", requirePermission("kora.brain.write"), k.generateSuggestions);
r.post("/brain/suggestions/review", requirePermission("kora.brain.write"), k.reviewSuggestions);

r.get("/history", k.koraHistory);
export default r;
