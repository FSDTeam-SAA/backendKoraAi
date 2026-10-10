import test from "node:test";
import assert from "node:assert/strict";
import router from "../route/novyaExternal.route.js";
import { verifyApiKey } from "../controller/novyaSettings.controller.js";
import { NvApiKey } from "../model/novyaSettings.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import User from "../model/user.model.js";

const invoke = (handler, req) => new Promise(resolve => handler(req, {}, resolve));
test("machine authentication rejects missing, expired and incorrectly scoped keys", async () => {
  const original = NvApiKey.findOne;
  let key;
  NvApiKey.findOne = filter => { assert.match(filter.hash, /^[a-f0-9]{64}$/); assert.equal(filter.status, "active"); return { select: async () => key }; };
  const req = () => ({ headers: { authorization: "Bearer nvy_fixture" } });
  try {
    assert.equal((await invoke(verifyApiKey("overview.read"), { headers: {} })).statusCode, 401);
    key = { expiresAt: new Date(0), scopes: ["overview.read"] };
    assert.equal((await invoke(verifyApiKey("overview.read"), req())).statusCode, 401);
    key = { scopes: ["system-health.read"] };
    assert.equal((await invoke(verifyApiKey("overview.read"), req())).statusCode, 403);
    let saves = 0; key = { scopes: ["overview.read"], save: async () => { saves++; } };
    const valid = req(); assert.equal(await invoke(verifyApiKey("overview.read"), valid), undefined);
    assert.equal(valid.apiKey, key); assert.equal(saves, 1);
  } finally { NvApiKey.findOne = original; }
});

test("a valid scoped key cannot bypass blocked owner or staff domain permissions", async () => {
  const originalUser = User.findById, originalMember = NvTeamMember.findOne;
  const route = router.stack.find(layer => layer.route?.path === "/overview").route.stack;
  let owner = { _id: "owner", role: "admin", isBlocked: true };
  User.findById = () => ({ select: async () => owner });
  NvTeamMember.findOne = () => ({ populate: () => ({ lean: async () => ({ status: "active", role_id: { permissions: ["devops.read"] } }) }) });
  try {
    const req = { apiKey: { createdBy: "owner" } };
    assert.equal((await invoke(route[1].handle, req)).statusCode, 403);
    owner = { ...owner, isBlocked: false }; assert.equal(await invoke(route[1].handle, req), undefined);
    assert.equal((await invoke(route[2].handle, req)).statusCode, 403);
    assert.equal((await invoke(router.stack[0].handle, { method: "POST" })).statusCode, 405);
  } finally { User.findById = originalUser; NvTeamMember.findOne = originalMember; }
});
