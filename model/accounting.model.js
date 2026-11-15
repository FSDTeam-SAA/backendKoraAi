// import mongoose, { Schema } from "mongoose";

// const accountingSchema = new Schema(
//   {
//     transaction_id: {
//       type: String,
//       unique: true,
//     },

//     owner_id: {
//       type: Schema.Types.ObjectId,
//       ref: "User",
//       required: true,
//     },

//     customer_id: {
//       type: Schema.Types.ObjectId,
//       ref: "Customer",
//       default: null,
//     },

//     amount: {
//       type: Number,
//       required: true,
//     },

//     type: {
//       type: String,
//       enum: [
//         "invoice",
//         "payment",
//         "refund",
//         "expense",
//       ],
//       default: "invoice",
//     },

//     status: {
//       type: String,
//       enum: [
//         "pending",
//         "paid",
//         "overdue",
//         "cancelled",
//       ],
//       default: "pending",
//     },

//     dueDate: {
//       type: Date,
//       default: null,
//     },

//     transaction_date: {
//       type: Date,
//       default: Date.now,
//     },

//     description: {
//       type: String,
//       default: "",
//     },

//     appointment_id: {
//       type: Schema.Types.ObjectId,
//       ref: "Appointment",
//       default: null,
//     },
//   },

//   {
//     timestamps: true,
//   }
// );


// accountingSchema.pre(
//   "save",
//   function () {

//     if (!this.transaction_id) {
//       this.transaction_id =
//         "INV-" +
//         new Date().getFullYear() +
//         "-" +
//         String(Date.now()).slice(-6);
//     }
//   }
// );


// const Accounting = mongoose.model(
//   "Accounting",
//   accountingSchema
// );

// export default Accounting;



import mongoose, { Schema } from "mongoose";

const accountingSchema = new Schema(
  {
    transaction_id: {
      type: String,
      unique: true,
    },

    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    customer_id: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
    },

    amount: {
      type: Number,
      required: true,
    },

    type: {
      type: String,
      enum: [
        "invoice",
        "payment",
        "refund",
        "expense",
      ],
      default: "invoice",
    },

    status: {
      type: String,
      enum: [
        "pending",
        "paid",
        "overdue",
        "cancelled",
      ],
      default: "pending",
    },

    dueDate: {
      type: Date,
      default: null,
    },

    transaction_date: {
      type: Date,
      default: Date.now,
    },

    description: {
      type: String,
      default: "",
    },

    appointment_id: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

accountingSchema.pre("save", function() {
  if (!this.transaction_id) {
    this.transaction_id =
      "INV-" +
      new Date().getFullYear() +
      "-" +
      String(Date.now()).slice(-6);
  }
});

// FIX: Check if model exists before creating it
const Accounting = mongoose.models.Accounting || mongoose.model("Accounting", accountingSchema);

export default Accounting;