import jwt from 'jsonwebtoken';
import User from '../model/user.model.js';
import Chat from '../model/chat.model.js';
import Inbox from '../model/inbox.model.js';
let ioInstance = null;
export async function socketIdentity(token) {
  const decoded=jwt.verify(token,process.env.JWT_ACCESS_SECRET);
  const user=await User.findById(decoded._id).select('name role isBlocked tokenVersion');
  if(!user||user.isBlocked||(decoded.tokenVersion??0)!==(user.tokenVersion??0))throw new Error('Unauthorized socket session');
  return user;
}
export async function mayJoinChat(userId,chatId){
  if(!/^[a-f\d]{24}$/i.test(String(chatId)))return false;
  return !!(await Chat.exists({_id:chatId,participants:userId})||await Inbox.exists({_id:chatId,participants:userId}));
}

export const initSocket = (io) => {
  ioInstance = io;
  io.use(async(socket,next)=>{
    try{
      const token=String(socket.handshake.auth?.token||socket.handshake.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
      const user=await socketIdentity(token);socket.data.userId=String(user._id);socket.data.token=token;next();
    }catch{next(new Error('Authentication required'));}
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.data.userId}`);
    socket.use(async(_packet,next)=>{try{await socketIdentity(socket.data.token);next();}catch{socket.disconnect(true);next(new Error('Session revoked'));}});
    console.log("Client connected:", socket.id);

    socket.on("join-user-room", (user) => {
      // console.log("join-user-room event received with user:", user.userId || user._id || user);
  if (!user) return;

const userId =user._id || user.userId || user;

  if (!userId || String(userId)!==socket.data.userId) return;
  // console.log("Joining user room for userId:1", userId);

  socket.data.userId = userId.toString();
  socket.join(`user:${userId}`);

  console.log(`Socket ${socket.id} joined user room: user:${userId}`);
});

socket.on("join-chat", async (chat) => {
  if (!chat) return;

  const chatId = chat._id || chat.chatId || chat;

  if (!chatId) return;
  try { if(!await mayJoinChat(socket.data.userId,chatId))return; } catch { return; }

  socket.join(`chat:${chatId.toString()}`);

  console.log(`Socket ${socket.id} joined chat room: chat:${chatId}`);
});

    // =========================
    // CHAT ROOM LEAVE
    // =========================
    socket.on("leave-chat", (chatId) => {
      if (!chatId) return;

      socket.leave(`chat:${chatId}`);

      console.log(`Socket ${socket.id} left chat room: chat:${chatId}`);
    });

    // =========================
    // TYPING EVENTS
    // =========================
    socket.on("typing-start", ({ chatId }) => {
      if (!chatId || !socket.data.userId) return;

      socket.to(`chat:${chatId}`).emit("typing-start", {
        userId: socket.data.userId,
        chatId,
      });
    });

    socket.on("typing-stop", ({ chatId }) => {
      if (!chatId || !socket.data.userId) return;

      socket.to(`chat:${chatId}`).emit("typing-stop", {
        userId: socket.data.userId,
        chatId,
      });
    });

    // =========================
    // WEBRTC SIGNALING
    // =========================
    socket.on("webrtc-offer", ({ to, offer, callId }) => {
      if (!to || !offer || !callId || !socket.data.userId) return;

      io.to(`user:${to}`).emit("webrtc-offer", {
        from: socket.data.userId,
        offer,
        callId,
      });
    });

    socket.on("webrtc-answer", ({ to, answer, callId }) => {
      if (!to || !answer || !callId || !socket.data.userId) return;

      io.to(`user:${to}`).emit("webrtc-answer", {
        from: socket.data.userId,
        answer,
        callId,
      });
    });

    socket.on("webrtc-ice-candidate", ({ to, candidate, callId }) => {
      if (!to || !candidate || !callId || !socket.data.userId) return;

      io.to(`user:${to}`).emit("webrtc-ice-candidate", {
        from: socket.data.userId,
        candidate,
        callId,
      });
    });

    socket.on("disconnect", () => {
      console.log("Client disconnected:", socket.id);
    });
  });

  return io;
};

export const getIO = () => {
  if (!ioInstance) {
    throw new Error("Socket.io not initialized");
  }

  return ioInstance;
};



//     let ioInstance = null;

// export const initSocket = (io) => {
//   ioInstance = io;

//   io.on("connection", (socket) => {
//     console.log("Client connected:", socket.id);

//     socket.on("join-user-room", (user) => {
//       if (!user) return;

//       const userId = user._id || user.userId || user;

//       if (!userId) return;

//       socket.data.userId = userId.toString();
//       socket.join(`user:${userId}`);

//       console.log(`Socket ${socket.id} joined user room: user:${userId}`);
//     });

//     // =========================
//     // CHAT ROOM JOIN (UPDATED)
//     // =========================
//     socket.on("join-chat", (chat) => {
//       if (!chat) return;

//       const chatId = chat._id || chat.chatId || chat;

//       if (!chatId) return;

//       socket.join(`chat:${chatId.toString()}`);

//       console.log(`Socket ${socket.id} joined chat room: chat:${chatId}`);
//     });

//     // =========================
//     // JOIN ALL USER'S GROUPS (NEW)
//     // =========================
//     socket.on("join-user-groups", async (userId, callback) => {
//       if (!userId && !socket.data.userId) {
//         if (callback) callback({ error: "User ID not provided" });
//         return;
//       }

//       const targetUserId = userId || socket.data.userId;

//       if (!targetUserId) {
//         if (callback) callback({ error: "Invalid user ID" });
//         return;
//       }

//       try {
//         // Dynamic import to avoid circular dependency
//         const Chat = (await import("../model/chat.model.js")).default;
        
//         const userGroups = await Chat.find({
//           type: "group",
//           participants: targetUserId
//         }).select("_id");
        
//         let joinedCount = 0;
//         userGroups.forEach(group => {
//           socket.join(`chat:${group._id.toString()}`);
//           joinedCount++;
//         });
        
//         console.log(`User ${targetUserId} joined ${joinedCount} group rooms`);
        
//         if (callback) {
//           callback({ 
//             success: true, 
//             joinedGroups: joinedCount,
//             groupIds: userGroups.map(g => g._id)
//           });
//         }
//       } catch (error) {
//         console.error("Error joining user groups:", error);
//         if (callback) {
//           callback({ error: "Failed to join groups" });
//         }
//       }
//     });

//     // =========================
//     // CHAT ROOM LEAVE
//     // =========================
//     socket.on("leave-chat", (chatId) => {
//       if (!chatId) return;

//       socket.leave(`chat:${chatId}`);

//       console.log(`Socket ${socket.id} left chat room: chat:${chatId}`);
//     });

//     // =========================
//     // LEAVE ALL USER'S GROUPS (NEW)
//     // =========================
//     socket.on("leave-user-groups", async (userId, callback) => {
//       if (!userId && !socket.data.userId) {
//         if (callback) callback({ error: "User ID not provided" });
//         return;
//       }

//       const targetUserId = userId || socket.data.userId;

//       if (!targetUserId) {
//         if (callback) callback({ error: "Invalid user ID" });
//         return;
//       }

//       try {
//         const Chat = (await import("../model/chat.model.js")).default;
        
//         const userGroups = await Chat.find({
//           type: "group",
//           participants: targetUserId
//         }).select("_id");
        
//         let leftCount = 0;
//         userGroups.forEach(group => {
//           socket.leave(`chat:${group._id.toString()}`);
//           leftCount++;
//         });
        
//         console.log(`User ${targetUserId} left ${leftCount} group rooms`);
        
//         if (callback) {
//           callback({ success: true, leftGroups: leftCount });
//         }
//       } catch (error) {
//         console.error("Error leaving user groups:", error);
//         if (callback) {
//           callback({ error: "Failed to leave groups" });
//         }
//       }
//     });

//     // =========================
//     // TYPING EVENTS (UPDATED WITH GROUP SUPPORT)
//     // =========================
//     socket.on("typing-start", ({ chatId }) => {
//       if (!chatId || !socket.data.userId) return;

//       socket.to(`chat:${chatId}`).emit("typing-start", {
//         userId: socket.data.userId,
//         chatId,
//       });
//     });

//     socket.on("typing-stop", ({ chatId }) => {
//       if (!chatId || !socket.data.userId) return;

//       socket.to(`chat:${chatId}`).emit("typing-stop", {
//         userId: socket.data.userId,
//         chatId,
//       });
//     });

//     // Alternative typing event with isTyping flag (for easier handling)
//     socket.on("typing", ({ chatId, isTyping }) => {
//       if (!chatId || !socket.data.userId) return;

//       socket.to(`chat:${chatId}`).emit("user-typing", {
//         userId: socket.data.userId,
//         chatId,
//         isTyping: isTyping || false
//       });
//     });

//     // =========================
//     // MESSAGE EVENTS
//     // =========================
//     socket.on("send-message", async (messageData, callback) => {
//       // This is handled by your controller, but we can add socket acknowledgment
//       if (callback) {
//         callback({ status: "received", messageId: messageData._id });
//       }
//     });

//     // =========================
//     // GROUP SPECIFIC EVENTS (NEW)
//     // =========================
    
//     // When user joins a specific group
//     socket.on("join-group", async ({ groupId, userId }, callback) => {
//       if (!groupId || (!userId && !socket.data.userId)) {
//         if (callback) callback({ error: "Group ID and User ID required" });
//         return;
//       }

//       const targetUserId = userId || socket.data.userId;

//       try {
//         const Chat = (await import("../model/chat.model.js")).default;
        
//         const group = await Chat.findOne({
//           _id: groupId,
//           type: "group",
//           participants: targetUserId
//         });

//         if (!group) {
//           if (callback) callback({ error: "Group not found or you're not a member" });
//           return;
//         }

//         socket.join(`chat:${groupId}`);
//         console.log(`User ${targetUserId} joined group: ${groupId}`);

//         // Notify other members that user joined the group room
//         socket.to(`chat:${groupId}`).emit("user-joined-group-room", {
//           userId: targetUserId,
//           groupId
//         });

//         if (callback) {
//           callback({ success: true, groupName: group.name });
//         }
//       } catch (error) {
//         console.error("Error joining group:", error);
//         if (callback) callback({ error: "Failed to join group" });
//       }
//     });

//     // When user leaves a specific group
//     socket.on("leave-group", ({ groupId, userId }, callback) => {
//       if (!groupId) {
//         if (callback) callback({ error: "Group ID required" });
//         return;
//       }

//       const targetUserId = userId || socket.data.userId;

//       socket.leave(`chat:${groupId}`);
//       console.log(`User ${targetUserId} left group room: ${groupId}`);

//       socket.to(`chat:${groupId}`).emit("user-left-group-room", {
//         userId: targetUserId,
//         groupId
//       });

//       if (callback) {
//         callback({ success: true });
//       }
//     });

//     // Group message read receipts
//     socket.on("mark-group-messages-read", ({ chatId, userId }) => {
//       if (!chatId || !userId) return;

//       socket.to(`chat:${chatId}`).emit("group-messages-read", {
//         chatId,
//         userId: userId || socket.data.userId,
//         readAt: new Date()
//       });
//     });

//     // =========================
//     // WEBRTC SIGNALING
//     // =========================
//     socket.on("webrtc-offer", ({ to, offer, callId }) => {
//       if (!to || !offer || !callId || !socket.data.userId) return;

//       io.to(`user:${to}`).emit("webrtc-offer", {
//         from: socket.data.userId,
//         offer,
//         callId,
//       });
//     });

//     socket.on("webrtc-answer", ({ to, answer, callId }) => {
//       if (!to || !answer || !callId || !socket.data.userId) return;

//       io.to(`user:${to}`).emit("webrtc-answer", {
//         from: socket.data.userId,
//         answer,
//         callId,
//       });
//     });

//     socket.on("webrtc-ice-candidate", ({ to, candidate, callId }) => {
//       if (!to || !candidate || !callId || !socket.data.userId) return;

//       io.to(`user:${to}`).emit("webrtc-ice-candidate", {
//         from: socket.data.userId,
//         candidate,
//         callId,
//       });
//     });

//     // Group call signaling
//     socket.on("group-call-offer", ({ to, offer, callId, groupId }) => {
//       if (!to || !offer || !callId || !groupId || !socket.data.userId) return;

//       io.to(`user:${to}`).emit("group-call-offer", {
//         from: socket.data.userId,
//         offer,
//         callId,
//         groupId
//       });
//     });

//     socket.on("group-call-answer", ({ to, answer, callId, groupId }) => {
//       if (!to || !answer || !callId || !groupId || !socket.data.userId) return;

//       io.to(`user:${to}`).emit("group-call-answer", {
//         from: socket.data.userId,
//         answer,
//         callId,
//         groupId
//       });
//     });

//     // =========================
//     // DISCONNECT
//     // =========================
//     socket.on("disconnect", () => {
//       console.log("Client disconnected:", socket.id);
      
//       // Notify groups that user went offline (optional)
//       if (socket.data.userId && socket.data.currentGroups) {
//         socket.data.currentGroups.forEach(groupId => {
//           socket.to(`chat:${groupId}`).emit("user-offline", {
//             userId: socket.data.userId,
//             groupId
//           });
//         });
//       }
//     });

//     // =========================
//     // ERROR HANDLING
//     // =========================
//     socket.on("error", (error) => {
//       console.error(`Socket error for ${socket.id}:`, error);
//     });
//   });

//   return io;
// };

// export const getIO = () => {
//   if (!ioInstance) {
//     throw new Error("Socket.io not initialized");
//   }

//   return ioInstance;
// };

// // Helper function to emit to all participants in a group
// export const emitToGroup = async (chatId, event, data) => {
//   try {
//     const io = getIO();
//     io.to(`chat:${chatId}`).emit(event, data);
//   } catch (error) {
//     console.error(`Error emitting to group ${chatId}:`, error);
//   }
// };

// // Helper function to emit to specific user
// export const emitToUser = async (userId, event, data) => {
//   try {
//     const io = getIO();
//     io.to(`user:${userId}`).emit(event, data);
//   } catch (error) {
//     console.error(`Error emitting to user ${userId}:`, error);
//   }
// };

// // Helper function to emit to multiple users
// export const emitToUsers = async (userIds, event, data) => {
//   try {
//     const io = getIO();
//     userIds.forEach(userId => {
//       io.to(`user:${userId}`).emit(event, data);
//     });
//   } catch (error) {
//     console.error(`Error emitting to users:`, error);
//   }
// };

// // Helper function to get socket rooms for a user (optional, for debugging)
// export const getUserRooms = async (userId) => {
//   try {
//     const io = getIO();
//     const sockets = await io.fetchSockets();
//     const userSockets = sockets.filter(s => s.data.userId === userId);
    
//     const rooms = [];
//     userSockets.forEach(socket => {
//       rooms.push(...Array.from(socket.rooms));
//     });
    
//     return [...new Set(rooms)];
//   } catch (error) {
//     console.error(`Error getting rooms for user ${userId}:`, error);
//     return [];
//   }
// };






 // =========================
    // USER ROOM JOIN
    // =========================
    // socket.on("join-user-room", (userId) => {
    //   if (!userId) return;

    //   socket.data.userId = userId.toString(); // Store userId in socket data for later use
    //   socket.join(`user:${userId}`);

    //   console.log(`Socket ${socket.id} joined user room: user:${userId}`);
    // });

    // // =========================
    // // CHAT ROOM JOIN
    // // =========================
    // socket.on("join-chat", (chatId) => {
    //   if (!chatId) return;

    //   socket.join(`chat:${chatId.toString()}`);

    //   console.log(`Socket ${socket.id} joined chat room: chat:${chatId}`);
    // });
