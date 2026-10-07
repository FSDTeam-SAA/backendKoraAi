import express from "express";
import upload from "../middleware/multer.middleware.js";
import * as k from "../controller/novyaKora.controller.js";
const r = express.Router();

r.post("/chat", k.chat);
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
r.get("/investigations/:id", k.investigationCrud.get);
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
r.post("/actions/:id/decision", k.decideAction);

r.get("/brain", k.brainOverview);
r.get("/brain/knowledge", k.listKnowledge);
r.post("/brain/knowledge", k.addKnowledge);
r.get("/brain/knowledge/:id", k.getKnowledge);
r.patch("/brain/knowledge/:id", k.updateKnowledge);
r.delete("/brain/knowledge/:id", k.deleteKnowledge);
r.get("/brain/sources", k.listKnowledgeSources);
r.post("/brain/import", upload.single("file"), k.importKnowledge);
r.post("/brain/suggest", k.generateSuggestions);
r.post("/brain/suggestions/review", k.reviewSuggestions);

r.get("/history", k.koraHistory);
export default r;
