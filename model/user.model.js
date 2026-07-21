import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },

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
    },

    // Reset password OTP
    resetPasswordOtp: {
      code: String,
      expiresAt: Date,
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
userSchema.methods.setOTP = function (code, min = 5) {
  this.otp = {
    code,
    expiresAt: new Date(Date.now() + min * 60 * 1000),
  };
};

userSchema.methods.isOTPValid = function (code) {
  return this.otp?.code === code && this.otp?.expiresAt > new Date();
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
    code,
    expiresAt: new Date(Date.now() + min * 60 * 1000),
  };
};

userSchema.methods.isResetPasswordOTPValid = function (code) {
  return (
    this.resetPasswordOtp?.code === code &&
    this.resetPasswordOtp?.expiresAt > new Date()
  );
};

userSchema.methods.clearResetPasswordOTP = function () {
  this.resetPasswordOtp = {
    code: null,
    expiresAt: null,
  };
};

// Static
userSchema.statics.findByEmail = function (email) {
  return this.findOne({ email: email.toLowerCase().trim() });
};

const User = mongoose.model("User", userSchema);

export default User;
