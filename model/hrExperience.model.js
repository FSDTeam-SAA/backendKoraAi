import { model, oid } from "../utils/novyaModel.js";
// Explicit, expiring grants; role membership never grants workforce-wide access.
export const NvPeopleAssignment = model("NvPeopleAssignment", {
  actor_id: oid("User", { required: true, index: true }),
  entityType: {
    type: String,
    enum: ["member", "candidate", "job"],
    required: true,
  },
  entity_id: oid(null, { required: true, index: true }),
  purposes: [String],
  fields: [String],
  expiresAt: { type: Date, required: true },
  grantedBy: oid("User"),
});
export const NvPeopleRequest = model("NvPeopleRequest", {
  request_code: { type: String, unique: true },
  owner_id: oid("User", { required: true, index: true }),
  member_id: oid("NvTeamMember"),
  title: { type: String, required: true },
  description: String,
  kind: {
    type: String,
    enum: [
      "role_change",
      "employment_change",
      "compensation",
      "access",
      "document",
      "other",
    ],
    default: "other",
  },
  status: { type: String, enum: ["pending", "cancelled"], default: "pending" },
  approval_id: oid("NvApproval"),
  purpose: String,
});

export const NvPeopleHelpFeedback = model(
  "NvPeopleHelpFeedback",
  {
    owner_id: oid("User", { required: true }),
    article_id: oid("NvArticle", { required: true }),
    helpful: { type: Boolean, required: true },
  },
  { indexes: [[{ owner_id: 1, article_id: 1 }, { unique: true }]] },
);
