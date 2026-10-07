/**
 * Realtime bridge on top of the EXISTING Socket.IO server (utils/socket.js, rooms are "user:<id>").
 * No change to socket.js needed: admin events are emitted to every admin's personal room.
 * Client listens for: novya:live:event | novya:live:session | novya:live:transcript
 */
import { getIO as getSocketIO } from "./socket.js";
import User from "../model/user.model.js";

let cache = { at: 0, ids: [] };
const adminIds = async () => {
  if (Date.now() - cache.at > 60_000) {
    cache = { at: Date.now(), ids: (await User.find({ role: "admin" }).select("_id").lean()).map((u) => String(u._id)) };
  }
  return cache.ids;
};

const emitToAdmins = async (event, payload) => {
  try {
    const io = getSocketIO();
    (await adminIds()).forEach((id) => io.to(`user:${id}`).emit(event, payload));
  } catch {
    /* socket not initialised (scripts/tests) — realtime is best-effort */
  }
};

/** Drop-in shim so controllers can call getIO()?.to("novya:admin").emit(event, payload) */
export const getIO = () => ({ to: () => ({ emit: (event, payload) => { emitToAdmins(event, payload); } }) });
export { emitToAdmins };
