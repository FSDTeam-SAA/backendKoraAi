import mongoose, { Schema } from "mongoose";

export const { Types } = mongoose;
export const oid = (ref, extra = {}) => ({ type: Schema.Types.ObjectId, ref, default: null, ...extra });
export const Mixed = Schema.Types.Mixed;

/** Create (or reuse) a model — safe with nodemon reloads */
export const model = (name, schemaDef, { indexes = [], opts = {} } = {}) => {
  const schema = new Schema(schemaDef, { timestamps: true, ...opts });
  indexes.forEach((i) => schema.index(...(Array.isArray(i[0]) || typeof i[0] === "object" ? i : [i])));
  return mongoose.models[name] || mongoose.model(name, schema);
};
