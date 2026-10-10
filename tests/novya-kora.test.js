import test from "node:test";
import assert from "node:assert/strict";
import { knowledgeUrl, isPublicAddress, fetchKnowledgeUrl } from "../utils/novyaKnowledgeUrl.js";
import { koraHistory, getInvestigation, updateConversation, shareConversation } from "../controller/novyaKora.controller.js";
import { NvConversation, NvInvestigation, NvAction, NvCase, NvKnowledge, NvFolder } from "../model/novyaKora.model.js";
import User from "../model/user.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";

const invoke = (handler, req) => new Promise((resolve, reject) => {
  const res = { status(code) { this.code = code; return this; }, json(body) { resolve({ code: this.code, ...body }); } };
  handler(req, res, reject);
});
test("URL knowledge import rejects credentials, non-HTTPS and custom ports", () => {
  assert.equal(knowledgeUrl("https://example.com/policy").hostname, "example.com");
  for (const url of ["http://example.com", "file:///etc/passwd", "https://user:password@example.com", "https://example.com:8443", "invalid"]) assert.throws(() => knowledgeUrl(url), /HTTPS/);
});
test("URL knowledge import rejects private, loopback, metadata and mapped addresses", async () => {
  for (const address of ["0.0.0.0", "10.1.2.3", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.254", "192.168.1.1", "100.64.0.1", "198.18.0.1", "192.0.2.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1"]) assert.equal(isPublicAddress(address), false, address);
  for (const address of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"]) assert.equal(isPublicAddress(address), true, address);
  await assert.rejects(fetchKnowledgeUrl("https://127.0.0.1"), /public internet/);
  await assert.rejects(fetchKnowledgeUrl("https://[::1]"), /public internet/);
});
test("History merges and paginates types without routing actions to conversation pages", async t => {
  const fixtures = [
    [NvConversation, [{ _id: "chat", title: "Chat", updatedAt: "2026-10-10T12:00:00Z" }]],
    [NvAction, [{ _id: "action", title: "Action", updatedAt: "2026-10-10T11:00:00Z" }]],
    [NvInvestigation, [{ _id: "investigation", title: "Investigation", updatedAt: "2026-10-10T10:00:00Z" }]],
    [NvCase, [{ _id: "case", title: "Case", updatedAt: "2026-10-10T09:00:00Z" }]],
    [NvKnowledge, [{ _id: "knowledge", title: "Knowledge", updatedAt: "2026-10-10T08:00:00Z" }]],
  ];
  for (const [Model, data] of fixtures) {
    t.mock.method(Model, "countDocuments", async () => data.length);
    t.mock.method(Model, "find", filter => {
      if (Model === NvConversation) assert.equal(filter.owner_id, "owner");
      const query = { sort() { return this; }, limit() { return this; }, select() { return this; }, lean: async () => data };
      return query;
    });
  }
  const req = { user: { _id: "owner" }, query: { page: "2", limit: "2" } };
  const response = await invoke(koraHistory, req);
  assert.equal(response.meta.total, 5); assert.equal(response.meta.pages, 3);
  assert.deepEqual(response.data.map(row => row.type), ["investigation", "case"]);
  assert.equal(response.data[1].href, "/kora/cases/case");
  const action = await invoke(koraHistory, { ...req, query: { type: "action", page: "1", limit: "2" } });
  assert.equal(action.meta.total, 1); assert.equal(action.data[0].href, "/kora/actions/action");
});
test("Investigation detail keeps private conversation messages scoped to owner or shared users", async t => {
  const id = "507f1f77bcf86cd799439011";
  t.mock.method(NvInvestigation, "findById", () => ({ populate() { return this; }, lean: async () => ({ _id: id, conversation_id: id, watchers: [] }) }));
  t.mock.method(NvConversation, "findOne", filter => { assert.deepEqual(filter.$or, [{ owner_id: "viewer" }, { sharedWith: "viewer" }]); return { lean: async () => null }; });
  const response = await invoke(getInvestigation, { user: { _id: "viewer" }, params: { id } });
  assert.equal(response.data.conversation, null); assert.equal(response.data.canReply, false);
});
test("Moving a conversation rejects a folder owned by another user before saving", async t => {
  const id = "507f1f77bcf86cd799439011";
  t.mock.method(NvFolder, "exists", async filter => { assert.equal(filter.owner_id, "owner"); return null; });
  const save = t.mock.method(NvConversation, "findOneAndUpdate", () => { throw new Error("Must not save"); });
  await assert.rejects(invoke(updateConversation, { params: { id }, user: { _id: "owner" }, body: { folder_id: id } }), /own folders/);
  assert.equal(save.mock.callCount(), 0);
});
test("Conversation sharing cannot grant access to non-admin or inactive users", async t => {
  const id = "507f1f77bcf86cd799439011", req = { params: { id }, user: { _id: "owner" }, body: { user_ids: [id] } };
  let users = 0, inactive = null;
  t.mock.method(User, "countDocuments", async filter => { assert.equal(filter.role, "admin"); assert.deepEqual(filter.isBlocked, { $ne: true }); return users; });
  t.mock.method(NvTeamMember, "exists", async () => inactive);
  const save = t.mock.method(NvConversation, "findOneAndUpdate", () => { throw new Error("Must not save"); });
  await assert.rejects(invoke(shareConversation, req), /active platform administrators/);
  users = 1; inactive = { _id: id };
  await assert.rejects(invoke(shareConversation, req), /active platform administrators/);
  assert.equal(save.mock.callCount(), 0);
  await assert.rejects(invoke(shareConversation, { ...req, body: { user_ids: "invalid" } }), /1 to 50/);
});
