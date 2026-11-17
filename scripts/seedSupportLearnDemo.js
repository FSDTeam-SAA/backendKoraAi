// Development seed for supporter-dashboard Learn (courses, knowledge, Help Center, gaps).
//   node scripts/seedSupportLearnDemo.js            -> inspect only
//   node scripts/seedSupportLearnDemo.js --apply    -> create missing records (never overwrites)
// Requires seedSupportDemo.js to have created the demo Support Team Lead first.
import "dotenv/config";
import mongoose from "mongoose";
import User from "../model/user.model.js";
import { NvCourseVersion, NvLearningAssignment, NvCertificate } from "../model/novyaLearn.model.js";
import { NvArticle, NvContentGap } from "../model/novyaSupport.model.js";

const apply = process.argv.includes("--apply");
const lessons = (titles) => titles.map((t, i) => ({ key: `l${i + 1}`, title: t, content: `${t}. This lesson explains the support procedure, the boundaries that apply and how to document the outcome in the Case.` }));
const quiz = [
  { key: "q1", prompt: "Which action is correct when a customer asks why NOVYA needs their personal data?", options: ["Use the data for any future support purpose once collected.", "Explain the specific purpose and only use it within that agreed scope.", "Share it internally whenever it may help another department.", "Keep it indefinitely in case it becomes useful later."], correctIndex: 1 },
  { key: "q2", prompt: "Who may approve a credit above your personal limit?", options: ["You, if the customer is upset", "Your Support Team Lead or Finance, as defined by policy", "Any colleague", "Kora"], correctIndex: 1 },
  { key: "q3", prompt: "What happens to the Case when you complete a Queue Item?", options: ["It is resolved automatically", "Nothing changes; Case resolution is a separate decision", "It is deleted", "It is escalated"], correctIndex: 1 },
  { key: "q4", prompt: "Where do customer conversations live?", options: ["In the internal Inbox", "In Queue and Case channels", "In Personal Brain", "In Office"], correctIndex: 1 },
  { key: "q5", prompt: "Before sending a customer update Kora prepared, you must…", options: ["Send it immediately", "Preview recipient, channel and content, then confirm", "Ask the customer for approval", "Nothing"], correctIndex: 1 },
];
const courses = [
  { courseKey: "support-gdpr", title: "Data Protection & GDPR", description: "Understand the principles, responsibilities and daily actions required to protect personal data at NOVYA.", required: true, due: 26, done: 2,
    lessons: lessons(["Why data protection matters", "Personal data at NOVYA", "Lawful handling and consent", "Customer communication", "Data incidents and reporting", "Secure daily workflows", "Final knowledge check"]), certificateDays: 365 },
  { courseKey: "support-security-basics", title: "Information Security Basics", description: "Security fundamentals for everyday support work.", required: true, due: 44, done: 0, lessons: lessons(["Account security", "Phishing and social engineering", "Secure sessions"]) },
  { courseKey: "support-product-foundations", title: "NOVYA Product Foundations", description: "How NOVYA products work and what customers ask most.", done: 3, lessons: lessons(["Platform overview", "Voice and WhatsApp", "Website builder", "Billing and plans"]) },
  { courseKey: "support-deescalation", title: "De-escalating Difficult Conversations", description: "Coaching for calm, clear customer conversations.", done: 1, lessons: lessons(["Listening first", "Naming the problem", "Agreeing the next step"]) },
  { courseKey: "support-handover", title: "Case Handover Excellence", description: "Handover notes that keep customer continuity.", lessons: lessons(["What a good handover contains", "Linking evidence", "Returning ownership"]) },
  { courseKey: "support-difficult", title: "Handling Difficult Conversations", description: "Support coaching for high-pressure calls.", lessons: lessons(["Preparing", "During the call", "After the call"]) },
  { courseKey: "support-onboarding", title: "Supporter Onboarding", description: "Your first week in NOVYA Support.", completed: true, lessons: lessons(["Welcome", "Tools", "Policies"]), certificateDays: 730 },
];
const knowledge = [
  ["Case escalation rules", "Support", "Supporters can resolve standard cases within their assigned scope. Escalations outside that scope require Teamleader review before a final customer decision is communicated."],
  ["Customer data handling", "Compliance", "Only show the fields and time range needed for the active support purpose. Mask credentials and payment data."],
  ["NOVYA Scale plan", "Products & Plans", "What the Scale plan includes and how upgrades are handled."],
  ["Support-to-resolution handover", "Support", "How to hand a case to Finance, Developer Operations or Privacy while keeping customer communication."],
  ["Support escalation guidance", "Support", "When and how to escalate with evidence."],
  ["SLA & escalation policy", "NOVYA", "SLA clocks, pauses and breach handling."],
];
const help = [
  ["Set up your NOVYA dashboard", "Getting Started", "published"], ["How Kora investigations work", "Kora Assistant", "published"],
  ["Connect your custom domain", "Website & Marketing", "in_review"], ["Understand invoice authorizations", "Billing & Plans", "draft"],
  ["Create roles and permissions", "Team & Access", "published"], ["Build your first automation", "Dashboard", "published"],
  ["WhatsApp provider troubleshooting", "Inbox & Channels", "in_review"], ["NOVYA release notes · August", "Getting Started", "draft"],
];
const gaps = [
  ["Why is my card charged twice?", "Billing & Plans", "search", "high", "new"], ["Connect an existing Google calendar", "Calendar & Tasks", "search", "high", "planned"],
  ["Transfer a live call to an employee", "Live View", "support_chat", "medium", "triaged"], ["Can Kora cancel a running workflow?", "Automations", "search", "high", "new"],
  ["Change an invoice authorization", "Billing & Plans", "negative_feedback", "high", "triaged"], ["Why is my website domain still pending?", "Website & Marketing", "search", "medium", "planned"],
  ["How does secure impersonation work?", "Security & Privacy", "support_agent", "low", "triaged"],
];

try {
  if (!process.env.MONGO_DB_URL) throw new Error("MONGO_DB_URL is not configured");
  if (apply && process.env.NODE_ENV === "production") throw new Error("This development seed does not write to production");
  await mongoose.connect(process.env.MONGO_DB_URL, { serverSelectionTimeoutMS: 15000 });
  const lead = await User.findOne({ email: "lena.hoffmann@novya.example.test" });
  if (!lead) throw new Error("Run scripts/seedSupportDemo.js --apply first");
  const out = { mode: apply ? "apply" : "inspect", courses: 0, assignments: 0, articles: 0, gaps: 0 };
  if (apply) {
    for (const c of courses) {
      let doc = await NvCourseVersion.findOne({ courseKey: c.courseKey, version: 1 });
      if (!doc) {
        doc = await NvCourseVersion.create({ courseKey: c.courseKey, version: 1, title: c.title, description: c.description, audience: ["support"], status: "published", lessons: c.lessons, quiz, passPercent: 80, maxAttempts: 3, certificateDays: c.certificateDays || 365, owner_id: lead._id, publishedAt: new Date() });
        out.courses++;
      }
      if (c.required || c.done || c.completed) {
        if (!(await NvLearningAssignment.exists({ learner_id: lead._id, course_id: doc._id }))) {
          const done = c.completed ? c.lessons.map((l) => l.key) : c.lessons.slice(0, c.done || 0).map((l) => l.key);
          const a = await NvLearningAssignment.create({
            learner_id: lead._id, course_id: doc._id, required: Boolean(c.required), dueAt: c.due ? new Date(Date.now() + c.due * 86400000) : undefined,
            state: c.completed ? "completed" : done.length ? "in_progress" : "not_started", completedLessons: done, lastLesson: done.at(-1), completedAt: c.completed ? new Date(Date.now() - 20 * 86400000) : undefined,
          });
          if (c.completed) {
            const cert = await NvCertificate.create({ learner_id: lead._id, assignment_id: a._id, courseKey: c.courseKey, courseVersion: 1, issuedAt: a.completedAt, expiresAt: new Date(Date.now() + 700 * 86400000) });
            a.certificate_id = cert._id;
            await a.save();
          }
          out.assignments++;
        }
      }
    }
    for (const [title, category, body] of knowledge) {
      if (await NvArticle.exists({ title, audience: "internal" })) continue;
      await NvArticle.create({ title, category, summary: body.slice(0, 140), body, status: "published", audience: "internal", author_id: lead._id, publishedAt: new Date(), tags: ["support"] });
      out.articles++;
    }
    for (const [title, category, status] of help) {
      if (await NvArticle.exists({ title, audience: "organizations" })) continue;
      await NvArticle.create({ title, category, summary: `${title} — step-by-step guidance.`, body: `## ${title}\n\nThis guide explains the steps in order.`, status, audience: "organizations", author_id: lead._id, publishedAt: status === "published" ? new Date() : undefined, views: status === "published" ? 120 : 0, helpfulYes: status === "published" ? 90 : 0, helpfulNo: status === "published" ? 8 : 0 });
      out.articles++;
    }
    for (const [query, category, source, impact, triage] of gaps) {
      if (await NvContentGap.exists({ query })) continue;
      await NvContentGap.create({ query, category, source, impact, triage, count: impact === "high" ? 12 : 5 });
      out.gaps++;
    }
  }
  console.log(JSON.stringify(out, null, 2));
} catch (e) {
  console.error(`Support learn seed failed: ${e.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted]")}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
