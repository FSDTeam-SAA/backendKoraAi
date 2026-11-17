// Development seed for the supporter-dashboard.
// Creates 1 Support Team Lead + 3 Supporters (direct reports) and sample Support data.
//   node scripts/seedSupportDemo.js            -> inspect only (no writes)
//   node scripts/seedSupportDemo.js --apply    -> create missing records (never overwrites)
// Credentials of newly created accounts are appended to .env.demo-users.local (git-ignored).
import "dotenv/config";
import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import User from "../model/user.model.js";
import { NvRole, NvTeamMember } from "../model/novyaTeam.model.js";
import { NvQueue, NvSupportConversation } from "../model/novyaSupport.model.js";
import { NvQueueItem } from "../model/novyaQueueItem.model.js";
import { NvCase } from "../model/novyaKora.model.js";
import { NvTask } from "../model/novyaOps.model.js";
import { NvCalendarEvent } from "../model/novyaCalendar.model.js";
import { roleCatalog } from "../utils/novyaRoleCatalog.js";

const apply = process.argv.includes("--apply");
const credentialsPath = new URL("../.env.demo-users.local", import.meta.url);
const people = [
  { key: "lead", name: "Lena Hoffmann", email: "lena.hoffmann@novya.example.test", slug: "support_lead", title: "Support Team Lead · Voice Support" },
  { key: "jonas", name: "Jonas Richter", email: "jonas.richter@novya.example.test", slug: "supporter", title: "Support Specialist · Chat Support" },
  { key: "mila", name: "Mila Becker", email: "mila.becker@novya.example.test", slug: "supporter", title: "Senior Supporter · Messaging Support" },
  { key: "ben", name: "Ben Fischer", email: "ben.fischer@novya.example.test", slug: "supporter", title: "Supporter · Billing Support" },
];
const day = (offsetDays, h = 9, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(h, m, 0, 0);
  return d;
};
const mins = (n) => new Date(Date.now() + n * 60000);

async function ensureRole(slug) {
  let role = await NvRole.findOne({ slug });
  if (!role) {
    if (!apply) return { _id: null, slug, missing: true };
    role = await NvRole.create({ ...roleCatalog[slug], slug, isSystem: true });
  }
  return role;
}

try {
  if (!process.env.MONGO_DB_URL) throw new Error("MONGO_DB_URL is not configured");
  if (apply && process.env.NODE_ENV === "production") throw new Error("This development seed does not write to production");
  await mongoose.connect(process.env.MONGO_DB_URL, { serverSelectionTimeoutMS: 15000 });

  const report = { mode: apply ? "apply" : "inspect", database: mongoose.connection.name, accounts: [], data: {} };
  const roles = { supporter: await ensureRole("supporter"), support_lead: await ensureRole("support_lead") };

  // ---------- Accounts ----------
  let credentialText = "";
  try { credentialText = await readFile(credentialsPath, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (!credentialText) credentialText = "# Local demo credentials. Do not commit or share publicly.\n";
  const resolved = {};
  for (const p of people) {
    let user = await User.findOne({ email: p.email });
    let member = user ? await NvTeamMember.findOne({ user_id: user._id }).populate("role_id", "slug") : null;
    if (user && member && member.role_id?.slug !== p.slug)
      throw new Error(`${p.email} already exists with a different staff role; nothing was changed`);
    if (user && !member && user.role !== "admin")
      throw new Error(`${p.email} already exists as a non-staff account; nothing was changed`);
    if (!apply) {
      report.accounts.push({ email: p.email, role: p.slug, status: user ? (member ? "exists" : "needs_membership") : "to_create" });
      continue;
    }
    if (!user) {
      const password = `${randomBytes(15).toString("base64url")}Aa1!`;
      const doc = new User({ name: p.name, email: p.email, password, role: "admin", verificationInfo: { verified: true } });
      await doc.validate();
      credentialText += `\nSUPPORT_DEMO_${p.key.toUpperCase()}_EMAIL=${p.email}\nSUPPORT_DEMO_${p.key.toUpperCase()}_ROLE=${p.slug}\nSUPPORT_DEMO_${p.key.toUpperCase()}_PASSWORD=${password}\n`;
      await writeFile(credentialsPath, credentialText, { mode: 0o600 }); // save before insert so the password is never lost
      user = await doc.save();
    }
    if (!member) {
      member = await NvTeamMember.create({
        member_code: `SUP-${user._id}`,
        user_id: user._id,
        name: p.name,
        email: p.email,
        title: p.title,
        role_id: roles[p.slug]._id,
        manager_id: p.key === "lead" ? null : resolved.lead?.member._id,
        status: "active",
        employment: { startDate: new Date("2025-03-18"), location: "Berlin" },
        lifecycle: [{ stage: "Support demo provisioning", date: new Date() }],
      });
    }
    resolved[p.key] = { user, member };
    report.accounts.push({ email: p.email, role: p.slug, status: "ready" });
  }

  if (apply) {
    const ids = Object.fromEntries(Object.entries(resolved).map(([k, v]) => [k, v.user._id]));
    const all = Object.values(ids);

    // ---------- Queues ----------
    const queueDefs = [
      { name: "Billing & Payments", slug: "billing-payments", skills: ["billing"], sla: { firstResponseMin: 30, resolutionHours: 24 } },
      { name: "Login & Access", slug: "login-access", skills: ["identity"], sla: { firstResponseMin: 20, resolutionHours: 8 } },
      { name: "Voice & Routing", slug: "voice-routing", skills: ["voice"], sla: { firstResponseMin: 15, resolutionHours: 12 } },
    ];
    const queues = {};
    for (const q of queueDefs) {
      queues[q.slug] = await NvQueue.findOneAndUpdate(
        { name: q.name },
        { $setOnInsert: { ...q, active: true, strategy: "least_busy" }, $addToSet: { members: { $each: all } } },
        { upsert: true, returnDocument: "after" },
      );
    }

    // ---------- Live interactions + queue items ----------
    const live = [
      { code: "DEMO-SUP-CNV-01", customer: "Mia König", email: "mia@atelier-koenig.example.test", channel: "phone", subject: "Billing correction", q: "billing-payments", priority: "high", text: "Two removed phone numbers still appear on the August invoice.", owner: "lead", status: "active" },
      { code: "DEMO-SUP-CNV-02", customer: "Jonas Weber", email: "jonas@nordlicht.example.test", channel: "whatsapp", subject: "Login blocked", q: "login-access", priority: "urgent", text: "Admin access failed after the organization enabled mandatory 2FA.", status: "waiting" },
      { code: "DEMO-SUP-CNV-03", customer: "Sarah Klein", email: "sarah@velvetroom.example.test", channel: "chat", subject: "Human handover", q: "voice-routing", priority: "medium", text: "Kora detected a complaint and transferred the conversation to support.", owner: "mila", status: "active" },
      { code: "DEMO-SUP-CNV-04", customer: "Max Williams", email: "max@fademasters.example.test", channel: "phone", subject: "Domain connection", q: "login-access", priority: "low", text: "Caller is asking about DNS verification for a new website domain.", status: "waiting" },
      { code: "DEMO-SUP-CNV-05", customer: "Unknown caller", email: "", channel: "phone", subject: "Subscription question", q: "billing-payments", priority: "medium", text: "Caller wants to understand usage limits before identifying their organization.", status: "waiting" },
      { code: "DEMO-SUP-CNV-06", customer: "Lea Hartmann", email: "lea@urbanglow.example.test", channel: "portal", subject: "Refund documents", q: "billing-payments", priority: "medium", text: "Customer uploaded the missing evidence required for the approved refund.", owner: "ben", status: "accepted" },
    ];
    let liveCreated = 0;
    for (const l of live) {
      if (await NvSupportConversation.exists({ conv_code: l.code })) continue;
      const conv = await NvSupportConversation.create({
        conv_code: l.code, customerName: l.customer, customerEmail: l.email, channel: l.channel, subject: l.subject,
        priority: l.priority, queue_id: queues[l.q]._id, owner_id: l.owner ? ids[l.owner] : null,
        messages: [{ from: "customer", authorName: l.customer, text: l.text }],
        sla: { firstResponseDueAt: mins(20), resolutionDueAt: mins(60 * 6) },
      });
      await NvQueueItem.create({
        queue_id: queues[l.q]._id, conversation_id: conv._id, status: l.status,
        owner_id: l.owner ? ids[l.owner] : null, slaDueAt: mins(15 + liveCreated * 7),
        history: [{ at: new Date(), status: l.status, reason: "Demo seed" }],
      });
      liveCreated++;
    }

    // ---------- Cases ----------
    const cases = [
      { code: "DEMO-SUP-CASE-01", title: "Billing correction", subject: "Atelier König", priority: "urgent", status: "in_progress", owner: "lead", summary: "Removed numbers still billed on the August invoice; €38 credit eligible pending Finance." },
      { code: "DEMO-SUP-CASE-02", title: "Login blocked", subject: "Nordlicht Agency", priority: "high", status: "triaged", owner: "lead", summary: "2FA enforcement locked the organization admin out." },
      { code: "DEMO-SUP-CASE-03", title: "WhatsApp handover", subject: "Velvet Room", priority: "medium", status: "in_progress", owner: "mila", summary: "Handover from Kora after a complaint." },
      { code: "DEMO-SUP-CASE-04", title: "Domain connection", subject: "FadeMasters", priority: "low", status: "waiting", owner: "jonas", waitingReason: "customer", summary: "Waiting for DNS records from the customer." },
      { code: "DEMO-SUP-CASE-05", title: "Call routing failure", subject: "Hair & One", priority: "high", status: "assigned", owner: "ben", summary: "Provider retry loop detected during multiple inbound calls." },
      { code: "DEMO-SUP-CASE-06", title: "Refund documents", subject: "Urban Glow", priority: "medium", status: "resolved", owner: "ben", summary: "Evidence received; refund approved." },
    ];
    let casesCreated = 0;
    for (const c of cases) {
      if (await NvCase.exists({ case_code: c.code })) continue;
      await NvCase.create({
        case_code: c.code, title: c.title, subjectName: c.subject, priority: c.priority, status: c.status,
        owner_id: ids[c.owner], summary: c.summary, waitingReason: c.waitingReason,
        sla: { firstResponseDueAt: mins(30), resolutionDueAt: mins(60 * (casesCreated + 2)) },
        nextActionAt: mins(60 * (casesCreated + 1)),
      });
      casesCreated++;
    }

    // ---------- Tasks ----------
    const tasks = [
      { code: "DEMO-SUP-TSK-01", title: "Resolve Atelier König billing correction", who: "lead", by: "lead", priority: "high", status: "todo", due: day(0, 10, 30) },
      { code: "DEMO-SUP-TSK-02", title: "Review Helio Systems routing notes", who: "lead", by: "lead", priority: "medium", status: "in_progress", due: day(0, 13, 0), source: "kora" },
      { code: "DEMO-SUP-TSK-03", title: "Prepare Nordlicht Agency callback", who: "lead", by: "lead", priority: "medium", status: "todo", due: day(0, 16, 0) },
      { code: "DEMO-SUP-TSK-04", title: "Update investigation handover notes", who: "lead", by: "lead", priority: "low", status: "todo", due: day(1, 10, 0) },
      { code: "DEMO-SUP-TSK-05", title: "Review SLA risk summary", who: "lead", by: "lead", priority: "low", status: "todo", due: day(3, 9, 0), source: "kora" },
      { code: "DEMO-SUP-TSK-06", title: "Complete GDPR learning module", who: "lead", by: "lead", priority: "medium", status: "todo", due: day(12, 9, 0), source: "approval" },
      { code: "DEMO-SUP-TSK-07", title: "Confirm DNS records with FadeMasters", who: "jonas", by: "lead", priority: "medium", status: "todo", due: day(0, 15, 0) },
      { code: "DEMO-SUP-TSK-08", title: "Send Velvet Room handover summary", who: "mila", by: "lead", priority: "high", status: "in_progress", due: day(0, 12, 0) },
      { code: "DEMO-SUP-TSK-09", title: "Attach Hair & One provider logs", who: "ben", by: "lead", priority: "high", status: "blocked", due: day(-1, 17, 0) },
    ];
    let tasksCreated = 0;
    for (const t of tasks) {
      if (await NvTask.exists({ task_code: t.code })) continue;
      await NvTask.create({
        task_code: t.code, title: t.title, assignee_id: ids[t.who], assignedBy: ids[t.by], priority: t.priority,
        status: t.status, dueDate: t.due, source: t.source || "manual",
      });
      tasksCreated++;
    }

    // ---------- Calendar ----------
    const events = [
      { title: "Billing callback · Atelier König", s: day(0, 9, 0), e: day(0, 9, 30), kind: "meeting" },
      { title: "SLA risk review", s: day(0, 10, 30), e: day(0, 11, 0), kind: "meeting" },
      { title: "Team coaching", s: day(1, 9, 0), e: day(1, 10, 0), kind: "meeting" },
      { title: "Queue stand-up", s: day(2, 9, 0), e: day(2, 9, 30), kind: "meeting" },
      { title: "Focus · Escalation review", s: day(2, 13, 0), e: day(2, 14, 30), kind: "focus" },
      { title: "Kora support briefing", s: day(3, 16, 0), e: day(3, 16, 30), kind: "meeting" },
    ];
    let eventsCreated = 0;
    for (const ev of events) {
      if (await NvCalendarEvent.exists({ owner_id: ids.lead, title: ev.title, cancelledAt: null })) continue;
      await NvCalendarEvent.create({
        title: ev.title, startsAt: ev.s, endsAt: ev.e, kind: ev.kind, owner_id: ids.lead,
        attendees: ev.title === "Team coaching" || ev.title === "Queue stand-up" ? all : [], visibility: "team",
      });
      eventsCreated++;
    }
    report.data = { queues: Object.keys(queues).length, liveCreated, casesCreated, tasksCreated, eventsCreated, credentialsFile: ".env.demo-users.local" };
  }
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(`Support demo seed failed: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted]")}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
