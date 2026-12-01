# utils/pg — Mongoose-compatible models on Prisma/Postgres

Lets controllers keep their Mongoose-style code while the data lives in Supabase Postgres.

```js
import { pgModel } from "../utils/pg/index.js";
const User = pgModel("User", {
  hooks: { async preSave() { /* this = doc */ } },
  methods: { fullName() { return this.name; } },
  statics: { byEmail(email) { return this.findOne({ email }); } },
});
await User.findById(id).select("name email").populate("addedBy", "name").lean();
```

## Works like Mongoose
- `find / findOne / findById / countDocuments / exists / distinct`, chain `select / sort / skip / limit / lean / populate / orFail / session`
- `create / insertMany / new Model(data).save()`, `doc.set / doc.save / doc.deleteOne / doc.populate / doc.isModified / doc.toObject`
- `updateOne / updateMany / findOneAndUpdate / findByIdAndUpdate / deleteOne / deleteMany / findOneAndDelete / bulkWrite`
- Update operators `$set $unset $inc $mul $min $max $push($each,$position,$slice,$sort) $addToSet $pull $pullAll $pop $setOnInsert $currentDate`, positional `$`, `$[]`, `$[x]` + `arrayFilters`, `upsert`
- Filters `$eq $ne $in $nin $gt(e) $lt(e) $exists $regex(literal) $not $or $and $nor $text $elemMatch(equality)`, dotted paths into Json (`"verificationInfo.verified"`, `"locations._id"`)
- Casting (query + body), setters (`lowercase/uppercase/trim`), defaults (incl. sub-documents), sub-document `_id`, `select:false` fields, validation messages, `err.code === 11000` on unique violations
- Transactions: `withTransaction(async () => {...})` — every model call inside joins it; `startSession()` shim for existing code

## Port by hand
- `Model.aggregate(...)` → `Model.prisma.groupBy(...)`, `Model.prisma.aggregate(...)`, or `db().$queryRaw` (use `Model.where(filter)` to reuse a Mongo filter)
- `new Types.ObjectId()` → `newId()`; `Types.ObjectId.isValid` → `isValidId`; `a.equals(b)` on ids → `sameId(a, b)` (ids are strings now)
- Regex that is not a plain literal (alternation, classes) → `contains` / `startsWith` or several conditions
- Sorting by a Json sub-path → sort in JS or promote the value to a column
- Schema `pre('find')` / `toJSON` transforms / custom validators → `hooks` / `methods` on `pgModel`

Schema source of truth during the migration: the Mongoose models. After changing one run
`npm run prisma:schema` (regenerates `prisma/schema.prisma` + `prisma/meta.json`) and create a migration.
Tests: `tests/helpers/pgTestDb.js` (in-process PGlite, or `TEST_DATABASE_URL`).
