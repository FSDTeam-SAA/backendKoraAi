import express from "express";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { NvCalendarEvent } from "../model/novyaCalendar.model.js";
import { assertId, ok, created, logAudit } from "../utils/novyaHelpers.js";
const router = express.Router();
const access = (userId) => ({ $or: [{ visibility: "team" }, { owner_id: userId }, { attendees: userId }] });
const fields = ["title", "description", "startsAt", "endsAt", "location", "kind", "visibility", "attendees", "meetingUrl"];
export function validateEvent(values) {
  const start = new Date(values.startsAt), end = new Date(values.endsAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) throw new AppError(400, "Event end must be after its start");
  if (!String(values.title || "").trim()) throw new AppError(400, "Event title is required");
  if (values.meetingUrl && !/^https?:\/\//i.test(values.meetingUrl)) throw new AppError(400, "Meeting URL must use http or https");
}
router.get("/", catchAsync(async (req,res) => {
  const from = new Date(req.query.from || new Date(Date.now()-7*86400000));
  const to = new Date(req.query.to || new Date(Date.now()+31*86400000));
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to-from > 366*86400000) throw new AppError(400, "A valid date range of at most one year is required");
  const events = await NvCalendarEvent.find({ ...access(req.user._id), startsAt: { $lt: to }, endsAt: { $gte: from } }).sort({ startsAt:1 }).limit(1000).populate("owner_id", "name email").lean();
  ok(res, events, "Internal calendar events");
}));
router.post("/", catchAsync(async (req,res) => {
  const body = Object.fromEntries(fields.filter(k=>req.body[k]!==undefined).map(k=>[k,req.body[k]]));
  validateEvent(body);
  const event = await NvCalendarEvent.create({ ...body, owner_id:req.user._id });
  await logAudit(req,{ action:"Calendar event created", entityType:"NvCalendarEvent",entityId:event._id,entityName:event.title });
  created(res,event,"Event created");
}));
router.patch("/:id", catchAsync(async (req,res) => {
  assertId(req.params.id); const event = await NvCalendarEvent.findOne({ _id:req.params.id,owner_id:req.user._id });
  if (!event) throw new AppError(404,"Event not found or not owned by you");
  const body = Object.fromEntries(fields.filter(k=>req.body[k]!==undefined).map(k=>[k,req.body[k]]));
  validateEvent({ ...event.toObject(),...body });event.set(body);await event.save();
  await logAudit(req,{ action:"Calendar event updated",entityType:"NvCalendarEvent",entityId:event._id,entityName:event.title });
  ok(res,event,"Event updated");
}));
router.delete("/:id", catchAsync(async (req,res) => {
  assertId(req.params.id);const event = await NvCalendarEvent.findOneAndDelete({ _id:req.params.id,owner_id:req.user._id });
  if (!event) throw new AppError(404,"Event not found or not owned by you");
  await logAudit(req,{ action:"Calendar event deleted",entityType:"NvCalendarEvent",entityId:event._id,entityName:event.title });
  ok(res,{ _id:event._id },"Event deleted");
}));
export default router;
