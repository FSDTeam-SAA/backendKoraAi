import Call from "../model/call.model.js";
import { getIO } from "./socket.js";
import { createNotifications } from "./notification.service.js";

export const startMissedCallTimeout = (callId, timeoutMs = 30000) => {
  setTimeout(async () => {
    try {
      const call = await Call.findById(callId);
      if (!call) return;

      if (call.status === "ringing") {
        call.status = "missed";
        call.endedAt = new Date();
        await call.save();

        const io = getIO();
        io.to(`user:${call.caller}`).emit("call-missed", call);
        io.to(`user:${call.receiver}`).emit("call-missed", call);

        await createNotifications({
          recipient: call.caller,
          sender: call.receiver,
          type: "call",
          title: "Missed call",
          body: "Your call was missed",
          link: `/call/${call._id}`,
          reference: call._id,
          referenceModel: "Call",
          metadata: {
            status: call.status,
            callType: call.type,
          },
        });

        await createNotifications({
          recipient: call.receiver,
          sender: call.caller,
          type: "call",
          title: "Missed call",
          body: "You missed a call",
          link: `/call/${call._id}`,
          reference: call._id,
          referenceModel: "Call",
          metadata: {
            status: call.status,
            callType: call.type,
          },
        });

        console.log(`Call ${callId} marked as missed`);
      }
    } catch (error) {
      console.error("Missed call timeout error:", error.message);
    }
  }, timeoutMs);
};
