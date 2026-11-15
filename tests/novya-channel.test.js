import test from "node:test";
import assert from "node:assert/strict";
import { NvLiveSession } from "../model/novyaLive.model.js";
import { channelOverview, channelDetail } from "../controller/novyaLive.controller.js";

const invoke = (handler, req = {}) => new Promise((resolve, reject) => {
  const res = { status: () => res, json: resolve };
  handler(req, res, reject);
});

test("channels remain discoverable without traffic and missing rates stay unavailable", async () => {
  const original = NvLiveSession.aggregate;
  try {
    NvLiveSession.aggregate = async () => [];
    const result = await invoke(channelOverview);
    assert.deepEqual(result.data.channels.map(row => row.channel), NvLiveSession.schema.path("channel").enumValues);
    assert.ok(result.data.channels.every(row => row.sessions === 0 && row.active === 0 && row.failureRatePct === null && row.humanHandoffPct === null && row.avgDurationSec === null));
    NvLiveSession.aggregate = async () => [{ _id: "whatsapp", total: 10, active: 2, failed: 1, handoffs: 3, avgDuration: 40 }];
    const populated = (await invoke(channelOverview)).data.channels.find(row => row.channel === "whatsapp");
    assert.deepEqual(populated, { channel: "whatsapp", sessions: 10, active: 2, today: 0, needsAttention: 0, failureRatePct: 10, avgDurationSec: 40, durationSamples: 0, humanHandoffPct: 30 });
  } finally { NvLiveSession.aggregate = original; }
});

test("unknown channels are rejected before querying sessions", async () => {
  await assert.rejects(invoke(channelDetail, { params: { channel: "unknown" } }), /Invalid channel/);
});
