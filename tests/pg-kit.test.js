// Behaviour tests for utils/pg (Mongoose-compatible models on Prisma/Postgres), run against PGlite.
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startTestDb } from "./helpers/pgTestDb.js";
import { pgModel, withTransaction, newId, isValidId, UnsupportedQueryError } from "../utils/pg/index.js";
import { searchFilter } from "../utils/novyaHelpers.js";

let tdb;
const User = pgModel("User");
const Org = pgModel("NvOrganization");
const Membership = pgModel("NvMembership");

before(async () => { tdb = await startTestDb(); }, { timeout: 120000 });
after(async () => { await tdb?.stop(); });
beforeEach(async () => { await tdb.reset(); });

const mkUser = (o = {}) => User.create({ name: "Owner", email: `u${Math.random().toString(36).slice(2)}@example.invalid`, password: "secret", role: "business_owner", ...o });

test("create: ObjectId-style _id, setters, DB defaults, hidden fields omitted on read", async () => {
  const u = await mkUser({ email: "  MiXed@Example.INVALID " });
  assert.ok(isValidId(u._id));
  assert.equal(u.id, String(u._id));
  assert.equal(u.email, "mixed@example.invalid"); // lowercase + trim
  assert.ok(u.createdAt instanceof Date);
  const found = await User.findById(u._id).lean();
  assert.equal(found.password, undefined); // select:false
  assert.equal(found._id, u._id);
  const withPw = await User.findById(u._id).select("+password").lean();
  assert.equal(withPw.password, "secret");
  const json = JSON.parse(JSON.stringify(await User.findById(u._id)));
  assert.equal(json._id, u._id);
  assert.equal(json.id, undefined);
});

test("validation errors look like Mongoose (required, enum)", async () => {
  await assert.rejects(User.create({ email: "a@example.invalid", password: "x" }), (e) => e.name === "ValidationError" && e.errors.name?.path === "name");
  await assert.rejects(mkUser({ role: "emperor" }), (e) => e.name === "ValidationError" && /not a valid enum value/.test(e.errors.role.message));
});

test("duplicate unique key surfaces as Mongo error code 11000", async () => {
  await mkUser({ email: "dup@example.invalid" });
  await assert.rejects(mkUser({ email: "dup@example.invalid" }), (e) => e.code === 11000 && /dup key/.test(e.message));
});

test("invalid id -> CastError; null id -> null", async () => {
  await assert.rejects(User.findById("not-an-id"), (e) => e.name === "CastError");
  assert.equal(await User.findById(null), null);
});

test("filters: $in, $ne matches null, regex search, $or, sort/skip/limit, count, exists, distinct", async () => {
  const a = await mkUser({ name: "Alice", role: "admin", jobTitle: "CTO" });
  await mkUser({ name: "Bob", role: "business_owner" });
  await mkUser({ name: "Carol", role: "business_owner", jobTitle: "CEO" });
  assert.equal(await User.countDocuments({ role: { $in: ["admin", "business_owner"] } }), 3);
  assert.equal(await User.countDocuments({ jobTitle: { $ne: "CTO" } }), 2); // includes Bob (null)
  const s = await User.find(searchFilter("alic", ["name", "email"])).lean();
  assert.deepEqual(s.map((x) => x.name), ["Alice"]);
  const page = await User.find({ $or: [{ role: "business_owner" }, { name: "Alice" }] }).sort({ name: -1 }).skip(1).limit(1).lean();
  assert.deepEqual(page.map((x) => x.name), ["Bob"]);
  assert.deepEqual(await User.exists({ name: "Alice" }), { _id: a._id });
  assert.equal(await User.exists({ name: "Nobody" }), null);
  assert.deepEqual((await User.distinct("role")).sort(), ["admin", "business_owner"]);
  assert.equal(await User.countDocuments({ notAField: "x" }), 0); // unknown path matches nothing (Mongo)
});

test("Json sub-paths: group filter and docArray element match", async () => {
  const u = await mkUser({ verificationInfo: { verified: true } });
  await mkUser();
  assert.equal(await User.countDocuments({ "verificationInfo.verified": true }), 1);
  const org = await Org.create({ name: "Org", owner_id: u._id, locations: [{ name: "Main" }, { name: "Branch", active: false }] });
  assert.ok(isValidId(org.locations[0]._id)); // subdocument _id
  assert.equal(org.locations[0].active, true); // subdocument default
  assert.equal(await Org.countDocuments({ "locations._id": org.locations[1]._id }), 1);
  assert.equal(await Org.countDocuments({ "locations.name": "Nowhere" }), 0);
});

test("populate: scalar ref with select, lean and document modes, missing ref -> null", async () => {
  const u = await mkUser({ name: "Pat" });
  const org = await Org.create({ name: "Org", owner_id: u._id });
  const lean = await Org.findById(org._id).populate("owner_id", "name").lean();
  assert.equal(lean.owner_id.name, "Pat");
  assert.equal(lean.owner_id.email, undefined);
  const doc = await Org.findOne({ _id: org._id }).populate({ path: "owner_id", select: "name email" });
  assert.equal(doc.owner_id.name, "Pat");
  await doc.save(); // populated ref must save back as the id
  assert.equal((await Org.findById(org._id).lean()).owner_id, u._id);
  const m = await Membership.create({ org_id: org._id, user_id: u._id, role: "owner" });
  const pm = await Membership.find({ _id: m._id }).populate("org_id user_id").lean();
  assert.equal(pm[0].org_id.name, "Org");
  assert.equal(pm[0].user_id.name, "Pat");
  await assert.rejects(Org.find().populate("nope"), /Cannot populate path/);
});

test("document save(): only changed fields, set(), isModified, deleteOne", async () => {
  const u = await mkUser({ name: "Before" });
  const d = await User.findById(u._id);
  assert.equal(d.isModified(), false);
  d.name = "After";
  d.set("verificationInfo.verified", true);
  assert.equal(d.isModified("name"), true);
  await d.save();
  const fresh = await User.findById(u._id).select("+password").lean();
  assert.equal(fresh.name, "After");
  assert.equal(fresh.verificationInfo.verified, true);
  assert.equal(fresh.password, "secret"); // untouched hidden field preserved
  await d.deleteOne();
  assert.equal(await User.findById(u._id), null);
});

test("updates: native $set/$inc, $push with subdoc _id, $pull, positional $, upsert", async () => {
  const u = await mkUser({ tokenVersion: 1 });
  const r = await User.updateOne({ _id: u._id }, { $inc: { tokenVersion: 2 }, $set: { jobTitle: "Lead" } });
  assert.equal(r.matchedCount, 1);
  const x = await User.findById(u._id).lean();
  assert.equal(x.tokenVersion, 3);
  assert.equal(x.jobTitle, "Lead");

  const org = await Org.create({ name: "Org", owner_id: u._id, tags: ["a"] });
  await Org.updateOne({ _id: org._id }, { $push: { locations: { name: "New" } }, $addToSet: { tags: { $each: ["a", "b"] } } });
  let o = await Org.findById(org._id).lean();
  assert.equal(o.locations.length, 1);
  assert.ok(isValidId(o.locations[0]._id));
  assert.deepEqual(o.tags, ["a", "b"]);
  await Org.updateOne({ _id: org._id, "locations._id": o.locations[0]._id }, { $set: { "locations.$.name": "Renamed" } });
  o = await Org.findById(org._id).lean();
  assert.equal(o.locations[0].name, "Renamed");
  await Org.updateOne({ _id: org._id }, { $pull: { locations: { _id: o.locations[0]._id }, tags: "a" } });
  o = await Org.findById(org._id).lean();
  assert.equal(o.locations.length, 0);
  assert.deepEqual(o.tags, ["b"]);

  const before = await User.findOneAndUpdate({ _id: u._id }, { $set: { jobTitle: "CTO" } });
  assert.equal(before.jobTitle, "Lead"); // Mongoose default returns the original
  const afterDoc = await User.findOneAndUpdate({ _id: u._id }, { jobTitle: "CEO" }, { new: true }).lean();
  assert.equal(afterDoc.jobTitle, "CEO");
  assert.equal(afterDoc.password, undefined);

  const up = await Membership.findOneAndUpdate({ org_id: org._id, user_id: u._id }, { $setOnInsert: { role: "manager" }, $set: { status: "active" } }, { upsert: true, new: true }).lean();
  assert.equal(up.role, "manager");
  assert.equal(up.org_id, org._id);
  const many = await User.updateMany({}, { $set: { timezone: "UTC" } });
  assert.equal(many.modifiedCount, 1);
});

test("withTransaction rolls back every model call inside it", async () => {
  await assert.rejects(withTransaction(async () => {
    await mkUser({ name: "Ghost" });
    throw new Error("boom");
  }), /boom/);
  assert.equal(await User.countDocuments({ name: "Ghost" }), 0);
});

test("insertMany, deleteMany, findOneAndDelete, hooks and methods", async () => {
  const docs = await User.insertMany([{ name: "A", email: "a1@example.invalid", password: "secret1" }, { name: "B", email: "b1@example.invalid", password: "secret1" }]);
  assert.equal(docs.length, 2);
  assert.equal(docs[0].password, undefined);
  const gone = await User.findOneAndDelete({ name: "A" });
  assert.equal(gone.name, "A");
  assert.equal((await User.deleteMany({})).deletedCount, 1);

  const Hooked = pgModel("NvMembership", { hooks: { preSave() { this.permissions = [...(this.permissions ?? []), "hooked"]; } }, methods: { label() { return `${this.role}@${this.org_id}`; } } });
  const u = await mkUser();
  const org = await Org.create({ name: "Org", owner_id: u._id });
  const m = await Hooked.create({ org_id: org._id, user_id: u._id, role: "owner" });
  assert.ok(m.permissions.includes("hooked"));
  assert.equal(m.label(), `owner@${org._id}`);
});

test("aggregate, regex alternation and in-memory fallback ($expr, complex regex)", async () => {
  await mkUser({ name: "abba", tokenVersion: 5 });
  await mkUser({ name: "tell", tokenVersion: 1 });
  await mkUser({ name: "zed", tokenVersion: 1 });
  assert.deepEqual(await User.aggregate([{ $match: { name: "none" } }, { $count: "n" }]), []);
  const grouped = await User.aggregate([{ $match: { role: "business_owner" } }, { $group: { _id: "$tokenVersion", n: { $sum: 1 } } }, { $sort: { _id: 1 } }]);
  assert.deepEqual(grouped, [{ _id: 1, n: 2 }, { _id: 5, n: 1 }]);
  assert.deepEqual((await User.find({ name: /^(a|b)+$/ }).lean()).map((u) => u.name), ["abba"]); // evaluated in memory
  assert.deepEqual((await User.find({ name: /tell|zed/ }).sort({ name: 1 }).lean()).map((u) => u.name), ["tell", "zed"]); // SQL OR
  assert.equal(await User.countDocuments({ $expr: { $gt: ["$tokenVersion", 2] } }), 1);
  await assert.rejects(User.find({ $where: "this.a" }), UnsupportedQueryError);
  assert.ok(isValidId(newId()));
});
