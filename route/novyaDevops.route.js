import express from "express";
import * as d from "../controller/novyaDevops.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
const r = express.Router();
r.use((req,res,next)=>req.method==='GET'?requirePermission('devops.read')(req,res,next):next());
const dev = requirePermission("devops.write");

r.get("/overview", d.devopsOverview);
r.get("/system-health", d.systemHealth);

r.get("/services", d.serviceList);
r.post("/services", dev, d.serviceCreate);
r.get("/services/:id", d.serviceGet);
r.patch("/services/:id", dev, d.serviceUpdate);
r.delete("/services/:id", dev, d.serviceDelete);
r.post("/services/:id/status", dev, d.serviceSetStatus);
r.post("/services/:id/failover-test", dev, d.testFailover);

r.get("/incidents", d.incidentList);
r.post("/incidents", dev, d.incidentCreate);
r.get("/incidents/:id", d.incidentGet);
r.patch("/incidents/:id", dev, d.incidentUpdate);
r.post("/incidents/:id/status", dev, d.incidentUpdateStatus);
r.post("/incidents/:id/postmortem", dev, d.incidentPostmortem);

r.get("/observability", d.observabilityOverview);
r.get("/traces", d.traceList);
r.post("/traces", dev, d.traceIngest);
r.get("/traces/:id", d.traceGet);
r.post("/traces/:id/link-incident", dev, d.traceLinkIncident);

r.get("/environments", d.envList);
r.post("/environments", dev, d.envCreate);
r.get("/environments/:id", d.envGet);
r.patch("/environments/:id", dev, d.envUpdate);
r.post("/environments/:id/variables", dev, d.envSetVariable);

r.get("/releases", d.releaseList);
r.post("/releases", dev, d.releaseCreate);
r.get("/releases/:id", d.releaseGet);
r.patch("/releases/:id", dev, d.releaseUpdate);

r.get("/deployments", d.deployList);
r.post("/deployments", requirePermission("devops.deploy"), d.deployCreate);
r.get("/deployments/:id", d.deployGet);
r.post("/deployments/:id/status", requirePermission("devops.deploy"), (req,res,next)=>next(Object.assign(new Error('Deployment outcomes require a signed CI provider event'),{statusCode:403})));
r.post("/deployments/:id/rollback", requirePermission("devops.deploy"), d.deployRollback);

r.get("/code-reviews", d.reviewList);
r.post("/code-reviews", dev, d.reviewCreate);
r.get("/code-reviews/:id", d.reviewGet);
r.patch("/code-reviews/:id", dev, d.reviewUpdate);
r.post("/code-reviews/:id/analyze", dev, d.reviewAi);
export default r;
