import { model, oid } from "../utils/novyaModel.js";
export const NvPeopleCoverage = model("NvPeopleCoverage", {
  owner_id: oid("User", { required: true, index: true }),
  name: { type: String, required: true },
  primary_id: oid("User", { required: true }),
  backup_id: oid("User"),
  startsAt: Date,
  endsAt: Date,
  notes: String,
  revision: { type: Number, default: 0 },
});
export const NvPeopleCoaching = model("NvPeopleCoaching", {
  owner_id: oid("User", { required: true, index: true }),
  member_id: oid("NvTeamMember", { required: true }),
  goal: { type: String, required: true },
  evidenceRef: String,
  dueAt: Date,
  status: { type: String, enum: ["open", "completed"], default: "open" },
});
