import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    isBlocked: { type: Boolean, default: false, index: true },
    tokenVersion: { type: Number, default: 0, min: 0 },
    // Set for accounts created with a temporary password (staff invites); cleared once the user picks their own.
    mustChangePassword: { type: Boolean, default: false },
    mfa: {
      enabled:{type:Boolean,default:false},
      secret:{type:String,select:false},
      pendingSecret:{type:String,select:false},
      pendingExpiresAt:Date,
      lastCounter:{type:Number,default:-1},
      verifiedAt:Date,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phoneNumber: {
      type: String,
      required: false,
      trim: true,
    },

    businessName: {
      type: String,
      required: false,
      trim: true,
},

    businessEmail: {
      type: String,
      required: false,
      lowercase: true,
      trim: true,
    },

    businessAddress: {
      type: String,
      required: false,
      trim: true,
    },

    website: {
      type: String,
      required: false,
      trim: true,
    },

    timezone: {
      type: String,
      required: false,
      trim: true,
    },

    jobTitle: {
      type: String,
      required: false,
      trim: true,
    },

    bio: {
      type: String,
      required: false,
      trim: true,
    },

    settings: {
      interface: {
        theme: { type: String, default: "Dark" },
        sidebarStyle: { type: String, default: "Expanded" },
        dateFormat: { type: String, default: "DD.MM.YYYY" },
        numberFormat: { type: String, default: "1.234,56 (DE)" },
      },
      business: {
        industry: { type: String, default: "Software & Technology" },
        workingHours: { type: String, default: "Mon - Fri, 09:00 - 18:00" },
        defaultCurrency: { type: String, default: "Euro (EUR)" },
        defaultAppointmentDuration: { type: String, default: "60 minutes" },
        defaultLanguage: { type: String, default: "English (EN)" },
        aiContext: { type: String, default: "" },
      },
      notifications: {
        email: { type: Boolean, default: true },
        push: { type: Boolean, default: true },
        sms: { type: Boolean, default: false },
        browser: { type: Boolean, default: true },
      },
      ai: {
        name: { type: String, default: "Kora" },
        language: { type: String, default: "English (US)" },
        tone: { type: String, default: "Professional" },
        responseLength: { type: String, default: "Balanced" },
      },
    },

    password: {
      type: String,
      required: true,
      minlength: 6,
      select: false,
    },

      role: {
      type: String,
      enum: [
        "admin",
        "sale_partner",
        "business_owner",
        "employee",
      ],
      default: "business_owner",
    },


    addedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
},

businessOwnerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
},

    service: {
      type: String,
      enum: [
        "Residential",
        "Retail",
        "Commercial Spa Service",
        "Vacation rental",
        "Religious Institution",
        "Health Clubs & Fitness Center",
        "Professional Sports Teams",
        "Manufacture Warranty",
        "Insurance Repair",
      ],
    },

    shiftStartTime: {
      type: String,
      default: "10:00 AM",
    },

    shiftEndTime: {
      type: String,
      default: "1:00 PM",
    },

    refreshToken: {
      type: String,
      default: "",
    },

    emailProviders: [
      {
        provider: {
          type: String,
          enum: ["gmail", "outlook"],
          required: true,
        },
        providerEmail: {
          type: String,
          lowercase: true,
          trim: true,
          default: "",
        },
        encryptedTokensJson: {
          type: String,
          default: "",
          select: false,
        },
        scopes: [{ type: String }],
        connectedAt: {
          type: Date,
          default: Date.now,
        },
        updatedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    // Email verification OTP
    otp: {
      code: String,
      expiresAt: Date,
      attempts: { type: Number, default: 0 },
    },

    // Reset password OTP
    resetPasswordOtp: {
      code: String,
      expiresAt: Date,
      attempts: { type: Number, default: 0 },
    },

    // Account invitation (one-time setup link emailed to a new account).
    // Only a SHA-256 hash of the token is stored; the raw token lives in the email link.
    invitation: {
      tokenHash: { type: String, select: false },
      sentAt: Date,
      expiresAt: Date,
      acceptedAt: Date,
    },

    verificationInfo: {
      verified: {
        type: Boolean,
        default: false,
      },
    },

    profileImage: {
      public_id: { type: String, default: "" },
      url: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

// Hash password
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password
userSchema.methods.comparePassword = function (pass) {
  return bcrypt.compare(pass, this.password);
};

// Email verification OTP methods
function validOtp(user, record, code) {
  if (!record?.code || record.expiresAt <= new Date() || record.attempts >= 5 || !/^\d{6}$/.test(String(code))) return false;
  const expected = crypto.createHash("sha256").update(`${user._id}:${code}`).digest("hex");
  const stored = Buffer.from(record.code);
  const supplied = Buffer.from(expected);
  return stored.length === supplied.length && crypto.timingSafeEqual(stored, supplied);
}
userSchema.methods.setOTP = function (code, min = 5) {
  this.otp = {
    code: crypto.createHash("sha256").update(`${this._id}:${code}`).digest("hex"),
    attempts: 0,
    expiresAt: new Date(Date.now() + min * 60 * 1000),
  };
};

userSchema.methods.isOTPValid = function (code) {
  return validOtp(this, this.otp, code);
};

userSchema.methods.clearOTP = function () {
  this.otp = {
    code: null,
    expiresAt: null,
  };
};

// Reset password OTP methods
userSchema.methods.setResetPasswordOTP = function (code, min = 5) {
  this.resetPasswordOtp = {
    code: crypto.createHash("sha256").update(`${this._id}:${code}`).digest("hex"),
    attempts: 0,
    expiresAt: new Date(Date.now() + min * 60 * 1000),
  };
};

userSchema.methods.isResetPasswordOTPValid = function (code) {
  return validOtp(this, this.resetPasswordOtp, code);
};

userSchema.methods.clearResetPasswordOTP = function () {
  this.resetPasswordOtp = {
    code: null,
    expiresAt: null,
  };
};

// Invitation link methods
export const hashInvitationToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

// Issues a fresh one-time token (replacing any previous one) and returns the raw value.
userSchema.methods.issueInvitation = function (days = 7) {
  const token = crypto.randomBytes(32).toString("base64url");
  this.invitation = {
    tokenHash: hashInvitationToken(token),
    sentAt: new Date(),
    expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
    acceptedAt: null,
  };
  return token;
};

// Static
userSchema.statics.findByEmail = function (email) {
  return this.findOne({ email: email.toLowerCase().trim() });
};

const User = mongoose.model("User", userSchema);

export default User;
