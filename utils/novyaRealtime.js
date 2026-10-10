/**
 * Realtime bridge on top of the EXISTING Socket.IO server (utils/socket.js, rooms are "user:<id>").
 * No change to socket.js needed: admin events are emitted to every admin's personal room.
 * Client listens for: novya:live:event | novya:live:session | novya:live:transcript
 */
import { getIO as getSocketIO } from "./socket.js";
import User from "../model/user.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";

let cache = { at: 0, ids: [] };
const adminIds = async () => {
  if (Date.now() - cache.at > 60_000) {
    cache = { at: Date.now(), ids: (await User.find({ role: "admin", isBlocked: { $ne: true } }).select("_id").lean()).map((u) => String(u._id)) };
  }
  return cache.ids;
};

const emitToAdmins = async (event, payload) => {
  try {
    const io = getSocketIO();
    const members=await NvTeamMember.find().populate("role_id","permissions").select("user_id status role_id access.permissionsOverride").lean();
    const byUser=new Map(members.map(member=>[String(member.user_id),member]));
    (await adminIds()).filter(id=>{
      const member=byUser.get(id);if(!member)return true;
      const permissions=[...(member.role_id?.permissions||[]),...(member.access?.permissionsOverride||[])];
      return ["active","invited","on_leave"].includes(member.status)&&permissions.some(permission=>["*","live.*","live.read"].includes(permission));
    }).forEach((id) => io.to(`user:${id}`).emit(event, payload));
  } catch {
    /* socket not initialised (scripts/tests) — realtime is best-effort */
  }
};

/** Drop-in shim so controllers can call getIO()?.to("novya:admin").emit(event, payload) */
export const getIO = () => ({ to: () => ({ emit: (event, payload) => { emitToAdmins(event, payload); } }) });
export { emitToAdmins };
