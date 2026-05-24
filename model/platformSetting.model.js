import mongoose, { Schema } from "mongoose";

const platformSettingSchema = new Schema(
  {
    // Singleton key — only one document allowed.
    key: {
      type: String,
      default: "global",
      unique: true,
    },

    // General
    platformName: { type: String, default: "KoraAI" },
    defaultLanguage: { type: String, default: "English" },
    timezone: { type: String, default: "GMT+1 Europe/Berlin" },
    primaryColor: { type: String, default: "#3b82f6" },
    maintenanceMode: { type: Boolean, default: false },
    showAnnouncements: { type: Boolean, default: true },
    platformLogo: {
      public_id: { type: String, default: "" },
      url: { type: String, default: "" },
    },

    // Email
    email: {
      fromName: { type: String, default: "KoraAI Support" },
      fromEmail: { type: String, default: "noreply@koraai.com" },
      replyToEmail: { type: String, default: "support@koraai.com" },
      provider: { type: String, default: "SendGrid" },
    },

    // Partner / Customer / Sales defaults
    partner: {
      defaultCommissionRate: { type: Number, default: 20 },
      autoApproveSignups: { type: Boolean, default: false },
      requireTwoFactor: { type: Boolean, default: false },
    },

    customer: {
      requireEmailVerification: { type: Boolean, default: true },
      allowSelfSignup: { type: Boolean, default: true },
    },

    sales: {
      defaultLeadSource: { type: String, default: "manual" },
      autoAssignLeads: { type: Boolean, default: false },
      conversionFollowUpDays: { type: Number, default: 7 },
    },

    territory: {
      enforceUniquePartner: { type: Boolean, default: true },
      autoSuggestOnLeadCreate: { type: Boolean, default: false },
    },

    workflows: {
      autoCancelStaleApprovals: { type: Boolean, default: false },
      staleApprovalDays: { type: Number, default: 14 },
    },

    support: {
      defaultPriority: {
        type: String,
        enum: ["low", "medium", "high", "urgent"],
        default: "medium",
      },
      autoAssignToAvailableAdmin: { type: Boolean, default: true },
      slaResponseHours: { type: Number, default: 24 },
    },

    security: {
      requireTwoFactorForAdmins: { type: Boolean, default: false },
      sessionTimeoutMinutes: { type: Number, default: 60 },
      passwordMinLength: { type: Number, default: 8 },
    },

    integrations: {
      googleCalendar: { type: Boolean, default: false },
      stripe: { type: Boolean, default: false },
      twilio: { type: Boolean, default: false },
    },

    lastUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

const PlatformSetting = mongoose.model("PlatformSetting", platformSettingSchema);

export default PlatformSetting;
