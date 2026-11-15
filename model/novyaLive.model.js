import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

export const NvLiveSession = model(
  "NvLiveSession",
  {
    session_code: { type: String, unique: true },
    org_id: oid("NvOrganization", { index: true }),
    location_id: { type: Schema.Types.ObjectId, index: true },
    channel: { type: String, enum: ["whatsapp", "phone", "website_chat", "email", "sms", "portal"], required: true },
    contact: { name: String, phone: String, email: String },
    topic: { type: String, default: "" },
    intent: { type: String, default: "" },
    aiNotes: { type: String, default: "" },
    status: { type: String, enum: ["active", "handoff", "completed", "needs_review", "failed"], default: "active", index: true },
    handledBy: { type: String, enum: ["kora", "human"], default: "kora" },
    agent_id: oid("User"),
    startedAt: { type: Date, default: Date.now },
    endedAt: Date,
    durationSec: { type: Number, default: 0 },
    transcript: [{ from: { type: String, enum: ["customer", "kora", "agent", "system"] }, text: String, at: { type: Date, default: Date.now } }],
    sentiment: { type: String, enum: ["positive", "neutral", "negative"], default: "neutral" },
    outcome: { type: String, default: "" },
    provider: { name: String, callSid: String, region: String },
    flagged: { type: Boolean, default: false },
    intervention: { by: oid("User"), at: Date, kind: { type: String, enum: ["join", "takeover", "whisper", "end", "escalate"] }, note: String },
    incident_id: oid("NvIncident"),
  },
  { indexes: [[{ status: 1, startedAt: -1 }]] }
);

/** Realtime activity feed rows (AI / organizations / teams / alerts) */
export const NvLiveEvent = model(
  "NvLiveEvent",
  {
    kind: { type: String, enum: ["ai", "organization", "team", "alert"], default: "ai", index: true },
    text: { type: String, required: true },
    org_id: oid("NvOrganization"),
    orgName: String,
    channel: String,
    status: { type: String, enum: ["completed", "active", "review", "joined", "handoff", "failed"], default: "completed" },
    ref: { model: String, id: Schema.Types.ObjectId },
    meta: Mixed,
    at: { type: Date, default: Date.now, index: true },
  }
);
