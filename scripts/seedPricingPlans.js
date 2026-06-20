/**
 * One-off seeder for the public pricing page — upserts the 4 plans (Starter,
 * Pro, Scale, Enterprise) exactly as shown in the Figma "Choose The Plan
 * That Fits You" screen.
 *
 * Run once with:
 *   node scripts/seedPricingPlans.js
 *
 * Re-running it is safe — plans are upserted by `slug`, so it only updates
 * existing rows instead of duplicating them.
 */
import "dotenv/config";
import mongoose from "mongoose";
import SubscriptionPlan from "../model/subscriptionPlan.model.js";

const plans = [
  {
    name: "Starter",
    slug: "starter",
    subtitle: "Solo Business",
    tagline: "Everything you need to get started and automate your business.",
    dashboardSystemNote:
      "Assistant, Inbox, Calendar, Live View, Basic Websites + booking, Accounting",
    icon: "user",
    monthlyPrice: 49,
    annualPrice: 49 * 12,
    currency: "eur",
    isCustom: false,
    badgeText: "",
    highlight: false,
    ctaLabel: "Start Free Trial",
    sortOrder: 1,
    usageItems: [
      { key: "ai_whatsapp", icon: "message-circle", label: "AI WhatsApp Assistant", type: "metered", amount: 120, unit: "min", period: "month" },
      { key: "website_chatbot", icon: "message-square", label: "Website AI Chatbot", type: "metered", amount: 100, unit: "conversations", period: "month" },
      { key: "kora_dashboard", icon: "layout-dashboard", label: "Kora Dashboard Assistant", type: "metered", amount: 500, unit: "messages", period: "month" },
      { key: "employees", icon: "users", label: "Employees", type: "not_included" },
      { key: "ai_phone", icon: "phone", label: "AI Phone Assistant", type: "not_included" },
      { key: "kora_mobile", icon: "smartphone", label: "Kora Mobile App Assistant", type: "not_included" },
    ],
  },
  {
    name: "Pro",
    slug: "pro",
    subtitle: "Growing Business",
    tagline: "Advanced tools and AI to grow smarter and save time.",
    dashboardSystemNote: "Everything in Starter, plus Full System, Employees and KoraGo",
    icon: "trending-up",
    monthlyPrice: 129,
    annualPrice: 129 * 12,
    currency: "eur",
    isCustom: false,
    badgeText: "BEST SELLER",
    highlight: true,
    ctaLabel: "Start Free Trial",
    sortOrder: 2,
    usageItems: [
      { key: "ai_phone", icon: "phone", label: "AI Phone Assistant", type: "metered", amount: 250, unit: "min", period: "month" },
      { key: "ai_whatsapp", icon: "message-circle", label: "AI WhatsApp Assistant", type: "metered", amount: 400, unit: "min", period: "month" },
      { key: "website_chatbot", icon: "message-square", label: "Website AI Chatbot", type: "metered", amount: 400, unit: "conversations", period: "month" },
      { key: "kora_dashboard", icon: "layout-dashboard", label: "Kora Dashboard Assistant", type: "metered", amount: 2000, unit: "messages", period: "month" },
      { key: "kora_mobile", icon: "smartphone", label: "Kora Mobile App Assistant", type: "metered", amount: 2000, unit: "messages", period: "month", note: "shared across employees" },
      { key: "employees", icon: "users", label: "Employees Included", type: "count", amount: 3, unit: "Employees" },
    ],
  },
  {
    name: "Scale",
    slug: "scale",
    subtitle: "Multi Location Business",
    tagline: "More power, more automation and more team members.",
    dashboardSystemNote: "Everything in Pro, plus Team Meetings, More Employees, Multi Location",
    icon: "building-2",
    monthlyPrice: 249,
    annualPrice: 249 * 12,
    currency: "eur",
    isCustom: false,
    badgeText: "",
    highlight: false,
    ctaLabel: "Start Free Trial",
    sortOrder: 3,
    usageItems: [
      { key: "ai_phone", icon: "phone", label: "AI Phone Assistant", type: "metered", amount: 750, unit: "min", period: "month" },
      { key: "ai_whatsapp", icon: "message-circle", label: "AI WhatsApp Assistant", type: "metered", amount: 1500, unit: "min", period: "month" },
      { key: "website_chatbot", icon: "message-square", label: "Website AI Chatbot", type: "metered", amount: 2000, unit: "conversations", period: "month" },
      { key: "kora_dashboard", icon: "layout-dashboard", label: "Kora Dashboard Assistant", type: "metered", amount: 10000, unit: "messages", period: "month" },
      { key: "kora_mobile", icon: "smartphone", label: "Kora Mobile App Assistant", type: "metered", amount: 10000, unit: "messages", period: "month", note: "shared across employees" },
      { key: "employees", icon: "users", label: "Employees Included", type: "count", amount: 10, unit: "Employees" },
    ],
  },
  {
    name: "Enterprise",
    slug: "enterprise",
    subtitle: "Enterprise Business",
    tagline: "Custom solutions with unlimited usage and dedicated support.",
    dashboardSystemNote:
      "Everything in Scale, plus Advanced Analytics, Custom Reports, API & Integrations",
    icon: "globe",
    monthlyPrice: 399,
    annualPrice: 0,
    currency: "eur",
    isCustom: true,
    badgeText: "",
    highlight: false,
    ctaLabel: "Start Free Trial",
    sortOrder: 4,
    usageItems: [
      { key: "ai_phone", icon: "check-circle", label: "Custom AI Phone Usage", type: "custom" },
      { key: "ai_whatsapp", icon: "check-circle", label: "Custom WhatsApp Usage", type: "custom" },
      { key: "website_chatbot", icon: "check-circle", label: "Custom Website Chatbot Usage", type: "custom" },
      { key: "kora_dashboard", icon: "check-circle", label: "Custom Kora Assistant Usage", type: "custom" },
      { key: "employees", icon: "check-circle", label: "Custom Employee Limits", type: "custom" },
      { key: "integrations", icon: "check-circle", label: "Custom Integrations", type: "custom" },
      { key: "support", icon: "check-circle", label: "Dedicated Support & Consultation", type: "custom" },
    ],
  },
];

const run = async () => {
  await mongoose.connect(process.env.MONGO_DB_URL);
  console.log("Connected to MongoDB. Seeding pricing plans...");

  for (const planData of plans) {
    const { slug } = planData;
    const result = await SubscriptionPlan.findOneAndUpdate(
      { slug },
      { $set: planData },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log(`  ✓ ${result.name} (${slug})`);
  }

  console.log("Done.");
  await mongoose.disconnect();
  process.exit(0);
};

run().catch((error) => {
  console.error("Seeding failed:", error);
  process.exit(1);
});