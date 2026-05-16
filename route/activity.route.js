import express from "express";
import { getActivityFeed, getActivityByEntity, getActivityStats, filterActivity, exportActivity } 
from "../controller/activity.controller.js";
import { protect} from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/stats", getActivityStats);
router.get("/filter", filterActivity);
router.get("/export", exportActivity);
router.get("/",  getActivityFeed);
router.get("/:entityType/:entityId", getActivityByEntity);

export default router;
