import mongoose, { Schema } from "mongoose";

export const { Types } = mongoose;
export const oid = (ref, extra = {}) => ({ type: Schema.Types.ObjectId, ...(ref ? {ref} : {}), default: null, ...extra });
export const Mixed = Schema.Types.Mixed;

/** Create (or reuse) a model — safe with nodemon reloads */
export const model = (name, schemaDef, { indexes = [], opts = {}, appendOnly = false } = {}) => {
  const schema = new Schema(schemaDef, { timestamps: true, ...opts });
  if(appendOnly){
    schema.pre('save',function(){if(!this.isNew&&this.isModified())throw new Error(`${name} is append-only`);});
    schema.pre(/^(update|delete|findOneAnd|replace)/,function(){const update=this.getUpdate?.();if(this.getOptions().upsert&&update&&Object.keys(update).every(k=>k==='$setOnInsert'))return;throw new Error(`${name} is append-only`);});
  }
  indexes.forEach((i) => schema.index(...(Array.isArray(i[0]) || typeof i[0] === "object" ? i : [i])));
  return mongoose.models[name] || mongoose.model(name, schema);
};
