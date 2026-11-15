import { model, oid } from "../utils/novyaModel.js";

// Internal NOVYA staff events. Customer appointments retain their existing model.
export const NvCalendarEvent = model("NvCalendarEvent", {
  title: { type: String, required: true, trim: true, maxlength: 200 },
  cancelledAt: Date,
  description: { type: String, default: "", maxlength: 10000 },
  startsAt: { type: Date, required: true, index: true },
  endsAt: { type: Date, required: true },
  location: { type: String, default: "" },
  kind: { type: String, enum: ["meeting", "focus", "deadline", "leave", "other"], default: "meeting" },
  visibility: { type: String, enum: ["private", "team"], default: "team" },
  owner_id: oid("User", { required: true, index: true }),
  attendees: [oid("User")],
  meetingUrl: { type: String, default: "" },
}, { indexes: [[{ startsAt: 1, endsAt: 1 }]] });
