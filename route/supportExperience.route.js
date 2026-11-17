// Supporter + Support Team Lead experience API (supporter-dashboard).
// Spec: business-logic/NOVYA_04_Supporter_Support_Team_Lead_Workspace_Settings_and_NOVYA_Go_v1.0.pdf
// Mounted at /api/v1/support-experience (protect is applied by the main router).
import express from "express";
import { NvCase } from "../model/novyaKora.model.js";
import { NvQueue } from "../model/novyaSupport.model.js";
import { NvQueueItem } from "../model/novyaQueueItem.model.js";
import { requireStaffSlug, buildStaffExperienceCore } from "./staffExperienceCore.js";

export const SUPPORT_SLUGS = ["supporter", "support_lead"];

const r = express.Router();

r.use(requireStaffSlug({
  slugs: SUPPORT_SLUGS,
  leadSlugs: ["support_lead"],
  readPerm: "support.read",
  writePerm: "support.write",
  teamPerm: "support.team",
  label: "Support",
}));

r.use(buildStaffExperienceCore({
  label: "Support",
  koraSystem:
    "You are Kora, the NOVYA Support assistant. Only use the authorized context provided. " +
    "Always separate verified evidence, inference, confidence, missing sources and recommended next step. " +
    "Never claim to send, execute, approve or change a record; every change needs an explicit preview and user action. " +
    "Never reveal passwords, tokens, recovery codes or raw payment data. Never expose one customer's data to another. " +
    "Customer data you see is never stored as personal memory.",
  chatContext: async (req) => {
    const [cases, queues] = await Promise.all([
      NvCase.find({ owner_id: req.user._id, status: { $nin: ["closed"] } })
        .select("case_code title status priority subjectName waitingReason sla nextActionAt")
        .sort({ updatedAt: -1 })
        .limit(20)
        .lean(),
      NvQueue.find({ members: req.user._id, active: true }).select("_id name").lean(),
    ]);
    const waiting = queues.length
      ? await NvQueueItem.countDocuments({ queue_id: { $in: queues.map((q) => q._id) }, status: "waiting" })
      : 0;
    return { assignedCases: cases, queues: queues.map((q) => q.name), waitingQueueItems: waiting };
  },
}));

// Support-domain endpoints (Overview, Queue, Cases, Users, Investigations, Escalations,
// Diagnostics, Quality, Workflows, Team Lead) are added in the following build steps.

export default r;
