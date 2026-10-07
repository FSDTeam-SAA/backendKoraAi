import express from "express";
import * as s from "../controller/novyaSettings.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
const r = express.Router();
const set = requirePermission("settings.write");

r.get("/", s.getSettings);
r.get("/kora/routing", s.koraRouting);
r.post("/kora/routes", set, s.addRoute);
r.patch("/kora/routes/:routeId", set, s.updateRoute);
r.delete("/kora/routes/:routeId", set, s.deleteRoute);

r.post("/branding/domains", set, s.addBrandDomain);
r.post("/branding/domains/:domainId/verify", set, s.verifyBrandDomain);
r.delete("/branding/domains/:domainId", set, s.removeBrandDomain);

r.get("/api-keys", s.apiKeyList);
r.post("/api-keys", set, s.apiKeyCreate);
r.post("/api-keys/:id/revoke", set, s.apiKeyRevoke);
r.get("/webhooks", s.webhookCrud.list);
r.post("/webhooks", set, s.webhookCrud.create);
r.get("/webhooks/:id", s.webhookCrud.get);
r.patch("/webhooks/:id", set, s.webhookCrud.update);
r.delete("/webhooks/:id", set, s.webhookCrud.remove);
r.post("/webhooks/:id/test", set, s.webhookTest);
r.post("/webhooks/:id/rotate-secret", set, s.webhookRotateSecret);

r.get("/integrations", s.integrationList);
r.get("/integrations/:provider", s.integrationGet);
r.put("/integrations/:provider", set, s.integrationUpsert);
r.post("/integrations/:provider/disconnect", set, s.integrationDisconnect);

r.get("/privacy-requests", s.privacyList);
r.post("/privacy-requests", s.privacyCreate);
r.patch("/privacy-requests/:id", s.privacyUpdate);

r.get("/audit", s.auditList);
r.get("/audit/export", requirePermission("audit.export"), s.auditExport);
r.get("/audit/:id", s.auditGet);
r.get("/compliance", s.complianceOverview);

// keep last: /:section
r.get("/:section", s.getSection);
r.put("/:section", set, s.updateSection);
r.post("/:section/reset", set, s.resetSection);
export default r;
