import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

// ───────── Website builder ─────────
export const NvWebsite = model("NvWebsite", {
  publicSlug: {type:String,unique:true,sparse:true},
  name: { type: String, required: true },
  org_id: oid("NvOrganization", { index: true }), // null = NOVYA's own website
  status: { type: String, enum: ["draft", "published", "unpublished"], default: "draft" },
  domain: String,
  theme: { type: Mixed, default: {} },
  brandKit_id: oid("NvBrandKit"),
  seo: { title: String, description: String, ogImage: String, robots: { type: String, default: "index,follow" } },
  config: {
    bookings: { enabled: { type: Boolean, default: false }, services: [oid("NvSiteService")], leadTimeHours: { type: Number, default: 2 }, calendarSync: Boolean },
    chatbot: { enabled: { type: Boolean, default: false }, persona: String, greeting: String, handoffEmail: String, knowledgeSources: [String], testedAt: Date },
  },
  versions: [{ version: Number, note: String, snapshot: Mixed, createdBy: oid("User"), at: { type: Date, default: Date.now } }],
  publishedVersion: Number,
  publishedAt: Date,
  lastEditedBy: oid("User"),
  navigation: [{ page_id: oid("NvSitePage", { required: true }), label: String, visible: { type: Boolean, default: true }, depth: { type: Number, enum: [0, 1], default: 0 } }],
});

export const NvSitePage = model("NvSitePage", {
  website_id: oid("NvWebsite", { required: true, index: true }),
  title: { type: String, required: true },
  slug: { type: String, required: true },
  status: { type: String, enum: ["draft", "published"], default: "draft" },
  kind: { type: String, enum: ["page", "landing", "legal", "blog_index"], default: "page" },
  html: { type: String, default: "" },
  css: { type: String, default: "" },
  blocks: [Mixed],
  seo: { title: String, description: String, noindex: Boolean },
  navOrder: { type: Number, default: 0 },
  showInNav: { type: Boolean, default: true },
  versions: [{ version: Number, title: String, slug: String, html: String, css: String, seo: Mixed, note: String, at: { type: Date, default: Date.now }, by: oid("User") }],
  generatedByKora: { type: Boolean, default: false },
  prompt: String,
}, { indexes: [[{ website_id: 1, slug: 1 }, { unique: true }]] });

export const NvWebsiteRelease = model('NvWebsiteRelease', {
  org_id: oid('NvOrganization', { required: true }), website_id: oid('NvWebsite', { required: true, index: true }),
  version: { type: Number, required: true }, note: String, snapshot: [Mixed], navigation: [Mixed], theme: Mixed, seo: Mixed, config: Mixed,
  createdBy: oid('User'),
}, { indexes: [[{ website_id: 1, version: 1 }, { unique: true }]], appendOnly: true });
export const NvWebsiteProposal = model('NvWebsiteProposal', {
  org_id: oid('NvOrganization', { required: true }), website_id: oid('NvWebsite', { required: true, index: true }), page_id: oid('NvSitePage', { required: true }),
  baseVersion: Number, html: String, css: String, prompt: String, summary: [String], status: { type: String, enum: ['proposed', 'applied', 'discarded'], default: 'proposed' }, createdBy: oid('User'),
});
export const NvWebsiteMessage = model('NvWebsiteMessage', {
  org_id: oid('NvOrganization', { required: true }), website_id: oid('NvWebsite', { required: true, index: true }), page_id: oid('NvSitePage'),
  role: { type: String, enum: ['user', 'kora'], required: true }, content: String, proposal_id: oid('NvWebsiteProposal'),
});
export const NvWebsiteComment = model('NvWebsiteComment', {
  org_id: oid('NvOrganization', { required: true }), website_id: oid('NvWebsite', { required: true, index: true }), page_id: oid('NvSitePage', { required: true }),
  content: String, kind: { type: String, enum: ['comment', 'note'], default: 'comment' }, resolved: { type: Boolean, default: false }, createdBy: oid('User'), authorName: String,
});

export const NvSiteService = model("NvSiteService", {
  website_id: oid("NvWebsite", { index: true }),
  name: { type: String, required: true },
  description: String,
  durationMin: { type: Number, default: 30 },
  price: { type: Number, default: 0 },
  currency: { type: String, default: "EUR" },
  active: { type: Boolean, default: true },
  image: String,
});

export const NvSiteProduct = model("NvSiteProduct", {
  website_id: oid("NvWebsite", { index: true }),
  name: { type: String, required: true },
  sku: String,
  description: String,
  price: { type: Number, default: 0 },
  currency: { type: String, default: "EUR" },
  stock: { type: Number, default: 0 },
  images: [String],
  active: { type: Boolean, default: true },
});

export const NvSiteOrder = model("NvSiteOrder", {
  order_code: { type: String, unique: true },
  website_id: oid("NvWebsite", { index: true }),
  customer: { name: String, email: String, phone: String },
  items: [{ product_id: oid("NvSiteProduct"), name: String, qty: Number, unitPrice: Number }],
  total: { type: Number, default: 0 },
  currency: { type: String, default: "EUR" },
  status: { type: String, enum: ["new", "paid", "fulfilled", "cancelled", "refunded"], default: "new" },
  notes: String,
});

export const NvBlogPost = model("NvBlogPost", {
  website_id: oid("NvWebsite", { index: true }),
  title: { type: String, required: true },
  slug: String,
  excerpt: String,
  body: String,
  status: { type: String, enum: ["draft", "scheduled", "published"], default: "draft" },
  author_id: oid("User"),
  tags: [String],
  seo: { title: String, description: String },
  publishAt: Date,
  publishedAt: Date,
  aiDrafted: { type: Boolean, default: false },
});

export const NvDomain = model("NvDomain", {
  website_id: oid("NvWebsite", { index: true }),
  domain: { type: String, required: true, unique: true, lowercase: true },
  status: { type: String, enum: ["pending", "verified", "failed"], default: "pending" },
  verificationToken: String,
  dnsRecords: [{ type: { type: String }, host: String, value: String, ok: { type: Boolean, default: false } }],
  ssl: { status: { type: String, default: "pending" }, expiresAt: Date },
  verifiedAt: Date,
});

export const NvRedirect = model("NvRedirect", {
  website_id: oid("NvWebsite", { index: true }),
  from: { type: String, required: true },
  to: { type: String, required: true },
  code: { type: Number, enum: [301, 302], default: 301 },
  hits: { type: Number, default: 0 },
});

// ───────── Automations ─────────
export const NvAutomation = model("NvAutomation", {
  name: { type: String, required: true },
  description: String,
  status: { type: String, enum: ["draft", "active", "paused", "error"], default: "draft", index: true },
  org_id: oid("NvOrganization", { index: true }),
  trigger: { type: { type: String, enum: ["event", "schedule", "webhook", "manual"], default: "event" }, event: String, cron: String, config: { type: Mixed, default: {} } },
  steps: [{ id: String, type: { type: String }, name: String, config: { type: Mixed, default: {} }, next: [String] }],
  runCount: { type: Number, default: 0 },
  failureCount: { type: Number, default: 0 },
  lastRunAt: Date,
  createdBy: oid("User"),
  version: { type: Number, default: 1 },
});

export const NvAutomationRun = model("NvAutomationRun", {
  org_id:oid('NvOrganization'),
  event_id:oid('NvDomainEvent'),
  definition:Mixed,
  definitionVersion:Number,
  cursor:String,
  waitingUntil:Date,
  approval_id:oid('NvBusinessRequest'),
  automation_id: oid("NvAutomation", { required: true, index: true }),
  status: { type: String, enum: ["queued", "running", "waiting", "approval_pending", "partial", "cancelled", "succeeded", "failed", "skipped"], default: "queued" },
  trigger: Mixed,
  stepLogs: [{ stepId: String, status: String, output: Mixed, error: String, at: Date }],
  startedAt: { type: Date, default: Date.now },
  finishedAt: Date,
  error: String,
},{indexes:[[{automation_id:1,event_id:1,definitionVersion:1},{unique:true,partialFilterExpression:{event_id:{$type:'objectId'}}}]]});

// ───────── Media ─────────
export const NvAsset = model("NvAsset", {
  location_id: String,
  deskContent: { type: Buffer, select: false },
  org_id: oid("NvOrganization", { index: true }),
  name: { type: String, required: true },
  type: { type: String, enum: ["image", "video", "audio", "document", "font", "other"], default: "image", index: true },
  file: { url: String, public_id: String, storageKey:String, mime: String, sizeBytes: Number, width: Number, height: Number },
  folder: { type: String, default: "/" },
  tags: [String],
  collection_ids: [oid("NvCollection")],
  source: { type: String, enum: ["upload", "generated", "brand_kit"], default: "upload" },
  prompt: String,
  checksum: String,
  usage: [{ type: { type: String }, ref: String, label: String }],
  versions: [{ url: String, public_id: String, at: { type: Date, default: Date.now }, by: oid("User"), note: String }],
  uploadedBy: oid("User"),
});

export const NvCollection = model("NvCollection", {
  org_id: oid("NvOrganization", { index: true }),
  name: { type: String, required: true },
  description: String,
  assets: [oid("NvAsset")],
  visibility: { type: String, enum: ["private", "team", "organization", "public"], default: "team" },
  members: [{ user_id: oid("User"), permission: { type: String, enum: ["view", "edit", "manage"], default: "view" } }],
  createdBy: oid("User"),
});

export const NvBrandKit = model("NvBrandKit", {
  org_id: oid("NvOrganization", { index: true }),
  name: { type: String, required: true },
  isDefault: { type: Boolean, default: false },
  logos: [{ label: String, url: String, variant: String }],
  colors: [{ name: String, hex: String, role: String }],
  typography: { heading: String, body: String, scale: Mixed },
  voice: { tone: String, personality: [String], dos: [String], donts: [String], sample: String },
});

// ───────── Marketing ─────────
export const NvAudience = model("NvAudience", {
  org_id: oid("NvOrganization", { index: true }),
  name: { type: String, required: true },
  description: String,
  filters: [{ field: String, op: { type: String, default: "eq" }, value: Mixed }],
  size: { type: Number, default: 0 },
  reachability: { email: { type: Number, default: 0 }, whatsapp: { type: Number, default: 0 }, sms: { type: Number, default: 0 } },
  history: [{ at: { type: Date, default: Date.now }, size: Number }],
  lastComputedAt: Date,
});

export const NvCampaign = model("NvCampaign", {
  org_id: oid("NvOrganization", { index: true }),
  camp_code: { type: String, unique: true },
  name: { type: String, required: true },
  objective: { type: String, enum: ["awareness", "leads", "conversion", "retention", "launch"], default: "leads" },
  status: { type: String, enum: ["draft", "pending_approval", "scheduled", "running", "paused", "completed"], default: "draft", index: true },
  channels: [{ type: String, enum: ["email", "whatsapp", "sms", "instagram", "facebook", "linkedin", "google_ads", "meta_ads"] }],
  audience_id: oid("NvAudience"),
  budget: { total: { type: Number, default: 0 }, spent: { type: Number, default: 0 }, currency: { type: String, default: "EUR" } },
  schedule: { start: Date, end: Date },
  content: [{ channel: String, headline: String, copy: String, asset_id: oid("NvAsset") }],
  requests: [{ type: { type: String }, text: String, status: { type: String, default: "open" }, at: { type: Date, default: Date.now } }],
  performance: { impressions: { type: Number, default: 0 }, clicks: { type: Number, default: 0 }, conversions: { type: Number, default: 0 }, revenue: { type: Number, default: 0 } },
  approval_id: oid("NvApproval"),
  owner_id: oid("User"),
});

export const NvTrendWatch = model("NvTrendWatch", {
  kind: { type: String, enum: ["topic", "competitor", "keyword", "hashtag"], default: "topic" },
  name: { type: String, required: true },
  following: { type: Boolean, default: true },
  collection: String,
  signals: [{ at: { type: Date, default: Date.now }, title: String, url: String, score: Number, summary: String }],
  alerts: { enabled: { type: Boolean, default: true }, threshold: { type: Number, default: 70 } },
}, {
  // Keep the existing persisted field/API name; acknowledge this reserved path only here.
  opts: { suppressReservedKeysWarning: true },
});

export const NvSocialAccount = model("NvSocialAccount", {
  org_id: oid("NvOrganization", { index: true }),
  platform: { type: String, enum: ["instagram", "facebook", "linkedin", "x", "tiktok", "youtube"], required: true },
  handle: String,
  status: { type: String, enum: ["connected", "needs_reconnect", "disconnected"], default: "connected" },
  followers: { type: Number, default: 0 },
  connectedAt: Date,
  tokenRef: String, // vault reference — tokens are never stored in this collection
});

export const NvSocialPost = model("NvSocialPost", {
  org_id: oid("NvOrganization", { index: true }),
  account_ids: [oid("NvSocialAccount")],
  content: { type: String, required: true },
  media: [oid("NvAsset")],
  status: { type: String, enum: ["draft", "scheduled", "published", "failed"], default: "draft", index: true },
  scheduledAt: Date,
  publishedAt: Date,
  metrics: { likes: { type: Number, default: 0 }, comments: { type: Number, default: 0 }, shares: { type: Number, default: 0 }, reach: { type: Number, default: 0 } },
  campaign_id: oid("NvCampaign"),
  createdBy: oid("User"),
});

export const NvEmailCampaign = model("NvEmailCampaign", {
  org_id: oid("NvOrganization", { index: true }),
  name: { type: String, required: true },
  kind: { type: String, enum: ["newsletter", "automation", "transactional"], default: "newsletter" },
  subject: String,
  preheader: String,
  fromName: String,
  audience_id: oid("NvAudience"),
  html: String,
  status: { type: String, enum: ["draft", "scheduled", "sending", "sent", "paused"], default: "draft", index: true },
  scheduledAt: Date,
  sentAt: Date,
  stats: { sent: { type: Number, default: 0 }, delivered: { type: Number, default: 0 }, opened: { type: Number, default: 0 }, clicked: { type: Number, default: 0 }, bounced: { type: Number, default: 0 }, unsubscribed: { type: Number, default: 0 } },
  campaign_id: oid("NvCampaign"),
});

// ───────── Office ─────────
export const NvOfficeDoc = model("NvOfficeDoc", {
  location_id: String,
  deskVisible: { type: Boolean, default: false },
  org_id: oid("NvOrganization", { index: true }),
  kind: { type: String, enum: ["doc", "sheet", "presentation"], required: true, index: true },
  title: { type: String, required: true },
  content: { type: Mixed, default: {} },
  folder: { type: String, default: "/" },
  status: { type: String, enum: ["draft", "final", "archived"], default: "draft" },
  sharedWith: [{ user_id: oid("User"), permission: { type: String, enum: ["view", "comment", "edit"], default: "view" } }],
  versions: [{ version: Number, content: Mixed, at: { type: Date, default: Date.now }, by: oid("User") }],
  owner_id: oid("User", { index: true }),
  lastEditedBy: oid("User"),
  generatedByKora: { type: Boolean, default: false },
  importedFrom: String,
});
