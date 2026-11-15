import test from "node:test";
import assert from "node:assert/strict";
import { mergeSettings, validateSettings } from "../utils/novyaSettings.js";
import { NvSettings, NvAudit, NvPrivacyRequest } from "../model/novyaSettings.model.js";
import { updateSection, resetSection, privacyCreate } from "../controller/novyaSettings.controller.js";

test("partial nested edits preserve siblings, false and zero; arrays can be cleared", () => {
  const current = { policies: { fallbackEnabled: true, providerLogging: false, perRequestBudgetEur: 2 }, modelRoutes: [{ workload: "chat" }] };
  const next = mergeSettings(current, { policies: { fallbackEnabled: false, perRequestBudgetEur: 0 }, modelRoutes: [] });
  assert.deepEqual(next, { policies: { fallbackEnabled: false, providerLogging: false, perRequestBudgetEur: 0 }, modelRoutes: [] });
  assert.equal(current.policies.fallbackEnabled, true);
});
test("unsafe nested keys and non-object settings are rejected", () => {
  for (const patch of [null, [], "text", JSON.parse('{"__proto__":{"polluted":true}}'), { nested: JSON.parse('{"constructor":{}}') }, { rows: [{ "$set": true }] }]) assert.throws(() => mergeSettings({}, patch), /Settings|Invalid/);
  assert.equal({}.polluted, undefined);
});
test("invalid configuration ranges fail before persistence", () => {
  for (const [section, value] of [["general", { platformName: "NOVYA", currency: "EUR", timezone: "invalid" }], ["security", { sessionTimeoutMinutes: -1, passwordMinLength: 10 }], ["security", { sessionTimeoutMinutes: 60.5, passwordMinLength: 10 }], ["branding", { primaryColor: "red", accentColor: "#ffffff" }], ["data", { retention: [{ kind: "messages", days: -1 }] }], ["advanced", { featureFlags: [{ key: "chat", rolloutPercent: 101 }] }], ["advanced", { featureFlags: {} }]]) assert.throws(() => validateSettings(section, value));
  assert.doesNotThrow(() => validateSettings("advanced", { featureFlags: [{ key: "chat", rolloutPercent: 0 }] }));
  assert.throws(() => validateSettings("security", { mfaRequired: "false" }), /boolean/);
  assert.throws(() => validateSettings("kora", { dataPolicy: { trainOnData: "true" } }), /boolean/);
});
test("privacy creation owns the initial state, deadline, handler and audit identity", async () => {
  const originalCreate = NvPrivacyRequest.create, originalAudit = NvAudit.create;
  let saved, evidence;
  NvPrivacyRequest.create = async values => { saved = new NvPrivacyRequest(values); await saved.validate(); return saved; };
  NvAudit.create = async entry => { evidence = entry; return entry; };
  const actor = new NvSettings()._id;
  try {
    const started = Date.now();
    await invoke(privacyCreate, { body: { kind: "export", subjectName: " Sam Taylor ", status: "completed", completedAt: new Date(), dueAt: "2000-01-01", handledBy: new NvSettings()._id }, user: { _id: actor, name: "Alex" } });
    assert.equal(saved.status, "received"); assert.equal(saved.completedAt, undefined); assert.equal(saved.subjectName, "Sam Taylor"); assert.equal(String(saved.handledBy), String(actor)); assert.ok(saved.dueAt.getTime() >= started + 30 * 86400000); assert.equal(evidence.entityName, saved.request_code);
    await assert.rejects(invoke(privacyCreate, { body: { kind: "export", subjectName: " " }, user: { _id: actor } }), /required/);
  } finally { NvPrivacyRequest.create = originalCreate; NvAudit.create = originalAudit; }
});
const invoke = (handler, req) => new Promise((resolve, reject) => handler(req, { status() { return this; }, json: resolve }, reject));
test("controller saves partial nested edits, audits changes and restores actual defaults", async () => {
  const doc = new NvSettings({ security: { mfaRequired: true, emergencyAccess: { enabled: true, contacts: ["admin@example.test"] } }, branding: { primaryColor: "#123456", domains: [{ domain: "admin.example.test", verified: true }] } });
  let saves = 0; doc.save = async () => { await doc.validate(); saves++; return doc; };
  const originalFind = NvSettings.findOne, originalAudit = NvAudit.create, audit = [];
  NvSettings.findOne = async () => doc; NvAudit.create = async entry => { audit.push(entry); return entry; };
  const req = (section, body, query = {}) => ({ params: { section }, body, query, user: { _id: doc._id, name: "Test administrator" } });
  try {
    await invoke(updateSection, req("security", { emergencyAccess: { enabled: false } }));
    assert.equal(doc.security.mfaRequired, true); assert.deepEqual([...doc.security.emergencyAccess.contacts], ["admin@example.test"]);
    await assert.rejects(invoke(updateSection, req("security", { mfaRequired: false })), /confirm/);
    await invoke(updateSection, req("security", { mfaRequired: false }, { confirm: "true" }));
    await invoke(resetSection, req("branding", {}));
    assert.equal(doc.branding.primaryColor, "#4F46E5"); assert.equal(doc.branding.domains[0].verified, true);
    await invoke(updateSection, req("kora", { policies: { perRequestBudgetEur: 0 } }));
    assert.equal(doc.kora.policies.fallbackEnabled, true);
    await assert.rejects(invoke(updateSection, req("kora", { dataPolicy: { trainOnData: true } })), /Training/);
    assert.equal(saves, 4); assert.equal(audit.length, 4); assert.ok(audit[2].before); assert.ok(audit[2].after);
  } finally { NvSettings.findOne = originalFind; NvAudit.create = originalAudit; }
});
