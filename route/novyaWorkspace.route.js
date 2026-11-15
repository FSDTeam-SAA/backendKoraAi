import express from "express";
import upload from "../middleware/multer.middleware.js";
import * as w from "../controller/novyaWorkspace.controller.js";
import { requirePermission } from '../utils/novyaPermissions.js';
const r = express.Router();
r.use((req,res,next)=>requirePermission(req.method==='GET'?'workspace.read':'workspace.write')(req,res,next));

// Website
r.get("/websites", w.siteList);
r.post("/websites", w.siteCreate);
r.get("/websites/:id", w.siteGet);
r.get("/websites/:id/overview", w.siteOverview);
r.patch("/websites/:id", w.siteUpdate);
r.delete("/websites/:id", w.siteDelete);
r.post("/websites/:id/generate", w.generatePage);
r.post("/websites/:id/publish", w.sitePublish);
r.get("/websites/:id/versions", w.siteVersions);
r.post("/websites/:id/rollback/:version", w.siteRollback);
r.get("/websites/:id/seo-audit", w.seoAudit);
r.get("/pages", w.pageList);
r.post("/pages", w.pageCreate);
r.get("/pages/:id", w.pageGet);
r.patch("/pages/:id", w.pageUpdate);
r.delete("/pages/:id", w.pageDelete);
r.post("/pages/:id/restore/:version", w.pageRestoreVersion);
for (const [path, c] of [["site-services", w.serviceCrud], ["site-products", w.productCrud], ["site-orders", w.orderCrud], ["blogs", w.blogCrud], ["redirects", w.redirectCrud], ["domains", w.domainCrud]]) {
  r.get(`/${path}`, c.list); r.post(`/${path}`, c.create); r.get(`/${path}/:id`, c.get); r.patch(`/${path}/:id`, c.update); r.delete(`/${path}/:id`, c.remove);
}
r.post("/blogs/draft", w.blogDraft);
r.post("/domains/:id/verify", w.verifyDomain);

// Automations
r.get("/automations/overview", w.autoOverview);
r.get("/automations/runs", w.autoRuns);
r.get("/automations", w.autoList);
r.post("/automations", w.autoCreate);
r.get("/automations/:id", w.autoGet);
r.patch("/automations/:id", w.autoUpdate);
r.delete("/automations/:id", w.autoDelete);
r.post("/automations/:id/run", w.autoRun);
r.post("/automations/:id/toggle", w.autoToggle);
r.get("/automations/:id/runs", w.autoRuns);

// Media
r.get("/media/storage", w.storageOverview);
r.get("/media/assets", w.assetList);
r.post("/media/upload", upload.single("file"), w.uploadAsset);
r.get("/media/assets/:id", w.assetGet);
r.patch("/media/assets/:id", w.assetUpdate);
r.delete("/media/assets/:id", w.assetDelete);
r.post("/media/assets/:id/replace", upload.single("file"), w.replaceAsset);
r.get("/media/collections", w.collectionList);
r.post("/media/collections", w.collectionCreate);
r.get("/media/collections/:id", w.collectionGet);
r.patch("/media/collections/:id", w.collectionUpdate);
r.delete("/media/collections/:id", w.collectionDelete);
r.post("/media/collections/:id/assets", w.collectionAddAssets);
r.get("/media/brand-kits", w.kitList);
r.post("/media/brand-kits", w.kitCreate);
r.get("/media/brand-kits/:id", w.kitGet);
r.patch("/media/brand-kits/:id", w.kitUpdate);
r.delete("/media/brand-kits/:id", w.kitDelete);

// Marketing
r.get("/marketing/overview", w.marketingOverview);
r.get("/marketing/campaigns", w.campList);
r.post("/marketing/campaigns", w.campCreate);
r.post("/marketing/campaigns/copy", w.campCopyDraft);
r.get("/marketing/campaigns/:id", w.campGet);
r.patch("/marketing/campaigns/:id", w.campUpdate);
r.delete("/marketing/campaigns/:id", w.campDelete);
r.post("/marketing/campaigns/:id/status", w.campSetStatus);
r.get("/marketing/campaigns/:id/performance", w.campPerformance);
r.get("/marketing/audiences", w.audList);
r.post("/marketing/audiences", w.audCreate);
r.get("/marketing/audiences/:id", w.audGet);
r.patch("/marketing/audiences/:id", w.audUpdate);
r.delete("/marketing/audiences/:id", w.audDelete);
r.post("/marketing/audiences/:id/compute", w.audCompute);
r.get("/marketing/emails", w.emailList);
r.post("/marketing/emails", w.emailCreate);
r.get("/marketing/emails/:id", w.emailGet);
r.patch("/marketing/emails/:id", w.emailUpdate);
r.delete("/marketing/emails/:id", w.emailDelete);
r.get("/marketing/emails/:id/stats", w.emailStats);
for (const [path, c] of [["trends", w.trendCrud], ["social/accounts", w.socialAccountCrud], ["social/posts", w.socialPostCrud]]) {
  r.get(`/marketing/${path}`, c.list); r.post(`/marketing/${path}`, c.create); r.get(`/marketing/${path}/:id`, c.get); r.patch(`/marketing/${path}/:id`, c.update); r.delete(`/marketing/${path}/:id`, c.remove);
}
r.get("/marketing/social/calendar", w.socialCalendar);

// Office
r.get("/office/docs", w.docList);
r.post("/office/docs", w.docCreate);
r.post("/office/docs/generate", w.docGenerate);
r.get("/office/docs/:id", w.docGet);
r.patch("/office/docs/:id", w.docUpdate);
r.delete("/office/docs/:id", w.docDelete);
r.get("/office/docs/:id/versions", w.docVersions);
r.put("/office/docs/:id/share", w.docShare);
export default r;
