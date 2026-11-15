// import mongoose, { Schema } from "mongoose";

// /**
//  * Subscription plans are created and managed by admins. Each plan maps to a
//  * Stripe Product with two recurring Prices (monthly + annual). The recurring
//  * `partnerCommission` is what a referring sale partner earns each billing cycle.
//  */
// const subscriptionPlanSchema = new Schema(
//   {
//     name: {
//       type: String,
//       required: true,
//       trim: true,
//     },

//     slug: {
//       type: String,
//       required: true,
//       unique: true,
//       lowercase: true,
//       trim: true,
//     },

//     description: {
//       type: String,
//       default: "",
//     },

//     // UI icon key: send | zap | bar-chart | crown
//     icon: {
//       type: String,
//       default: "zap",
//     },

//     monthlyPrice: {
//       type: Number,
//       default: 0,
//     },

//     // Total charged per year on the annual plan (already discounted).
//     annualPrice: {
//       type: Number,
//       default: 0,
//     },

//     currency: {
//       type: String,
//       default: "eur",
//       lowercase: true,
//     },

//     // Enterprise-style "Contact Us" plan — no self-serve checkout.
//     isCustom: {
//       type: Boolean,
//       default: false,
//     },

//     // Recurring commission paid to the referring partner each cycle (€).
//     partnerCommission: {
//       type: Number,
//       default: 0,
//     },

//     features: {
//       type: [String],
//       default: [],
//     },

//     // -1 means unlimited.
//     limits: {
//       employees: { type: Number, default: 0 },
//       customers: { type: Number, default: 0 },
//       storageGb: { type: Number, default: 0 },
//       aiCredits: { type: Number, default: 0 },
//       automations: { type: Number, default: 0 },
//       supportRequests: { type: Number, default: 0 },
//     },

//     highlight: {
//       type: Boolean,
//       default: false,
//     },

//     sortOrder: {
//       type: Number,
//       default: 0,
//     },

//     isActive: {
//       type: Boolean,
//       default: true,
//     },

//     // Stripe references (populated when keys are configured)
//     stripeProductId: { type: String, default: "" },
//     stripeMonthlyPriceId: { type: String, default: "" },
//     stripeAnnualPriceId: { type: String, default: "" },
//   },
//   {
//     timestamps: true,
//   }
// );

// const SubscriptionPlan = mongoose.model("SubscriptionPlan", subscriptionPlanSchema);

// export default SubscriptionPlan;



import mongoose, { Schema } from "mongoose";

/**
 * One row in a plan's "Included Usage" list on the public pricing page
 * (e.g. "AI WhatsApp Assistant — 120 min / month", "Employees — Not Included").
 * `key` is a stable id (ai_phone, ai_whatsapp, website_chatbot, kora_dashboard,
 * kora_mobile, employees, ...) so the frontend can align/compare rows across
 * plans if it wants to; it has no effect on the backend itself.
 */
const usageItemSchema = new Schema(
  {
    key: { type: String, default: "", trim: true },

    // lucide-react icon name the frontend should render next to this row.
    icon: { type: String, default: "zap" },

    // Left-hand label, e.g. "AI WhatsApp Assistant". For type "custom" this
    // is the entire line (e.g. "Custom AI Phone Usage") since those rows
    // don't have a separate value on the right.
    label: { type: String, required: true, trim: true },

    type: {
      type: String,
      enum: ["metered", "count", "unlimited", "not_included", "custom"],
      default: "metered",
    },

    // Used by "metered" (e.g. 120) and "count" (e.g. 3) types. Null otherwise.
    amount: { type: Number, default: null },

    // Unit shown after amount, e.g. "min", "conversations", "messages", "Employees".
    unit: { type: String, default: "" },

    // Billing period suffix, e.g. "month". Leave blank for one-off counts.
    period: { type: String, default: "month" },

    // Optional parenthetical, e.g. "shared across employees".
    note: { type: String, default: "" },
  },
  { _id: false }
);

/**
 * Subscription plans are created and managed by admins. Each plan maps to a
 * Stripe Product with two recurring Prices (monthly + annual). The recurring
 * `partnerCommission` is what a referring sale partner earns each billing cycle.
 */
const subscriptionPlanSchema = new Schema(
  {
    canonicalSlug: {type:String,index:true},
    catalogVersion: {type:Number,default:0},
    name: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    // Short line under the plan name, e.g. "Solo Business", "Growing Business".
    subtitle: {
      type: String,
      default: "",
      trim: true,
    },

    description: {
      type: String,
      default: "",
    },

    // 1–2 line pitch shown under the price, e.g. "Everything you need to get
    // started and automate your business." Falls back to `description` if blank.
    tagline: {
      type: String,
      default: "",
    },

    // Short text under "DASHBOARD SYSTEM", e.g. "Everything in Starter, plus
    // Full System, Employees and KoraGo".
    dashboardSystemNote: {
      type: String,
      default: "",
    },

    // Structured "Included Usage" rows for the public pricing page.
    usageItems: {
      type: [usageItemSchema],
      default: [],
    },

    // Pill shown over the card, e.g. "BEST SELLER". Empty = no badge.
    badgeText: {
      type: String,
      default: "",
      trim: true,
    },

    // Text on the plan's CTA button. Defaults to "Start Free Trial".
    ctaLabel: {
      type: String,
      default: "Start Free Trial",
      trim: true,
    },

    // UI icon key: user | trending-up | building-2 | globe (or any lucide-react name)
    icon: {
      type: String,
      default: "zap",
    },

    monthlyPrice: {
      type: Number,
      default: 0,
    },

    // Total charged per year on the annual plan (already discounted).
    annualPrice: {
      type: Number,
      default: 0,
    },

    currency: {
      type: String,
      default: "eur",
      lowercase: true,
    },

    // Enterprise-style "Contact Us" plan — no self-serve checkout.
    isCustom: {
      type: Boolean,
      default: false,
    },

    // Recurring commission paid to the referring partner each cycle (€).
    partnerCommission: {
      type: Number,
      default: 0,
    },

    features: {
      type: [String],
      default: [],
    },

    // -1 means unlimited.
    limits: {
      employees: { type: Number, default: 0 },
      customers: { type: Number, default: 0 },
      storageGb: { type: Number, default: 0 },
      aiCredits: { type: Number, default: 0 },
      automations: { type: Number, default: 0 },
      supportRequests: { type: Number, default: 0 },
    },

    highlight: {
      type: Boolean,
      default: false,
    },

    sortOrder: {
      type: Number,
      default: 0,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    // Stripe references (populated when keys are configured)
    stripeProductId: { type: String, default: "" },
    stripeMonthlyPriceId: { type: String, default: "" },
    stripeAnnualPriceId: { type: String, default: "" },
  },
  {
    timestamps: true,
  }
);

/**
 * Turns a usageItem subdocument into the exact right-hand display string used
 * on the pricing page ("120 min / month", "Up to 3 Employees", "Not Included",
 * "Custom AI Phone Usage", ...). Computed at read-time so admins only ever
 * have to edit `amount` / `unit` / `note` and never type the sentence by hand.
 */
export const formatUsageDisplay = (item = {}) => {
  const amount = Number(item.amount || 0).toLocaleString("en-US");

  switch (item.type) {
    case "metered": {
      const base = `${amount} ${item.unit}${item.period ? ` / ${item.period}` : ""}`.trim();
      return item.note ? `${base} (${item.note})` : base;
    }
    case "count": {
      const base = `Up to ${amount} ${item.unit}`.trim();
      return item.note ? `${base} (${item.note})` : base;
    }
    case "unlimited":
      return "Unlimited";
    case "not_included":
      return "Not Included";
    case "custom":
    default:
      return item.label;
  }
};

const SubscriptionPlan = mongoose.model("SubscriptionPlan", subscriptionPlanSchema);

export default SubscriptionPlan;
