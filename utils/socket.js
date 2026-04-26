let ioInstance = null;

export const initSocket = (io) => {
  ioInstance = io;

  io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);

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


    socket.on("join-user-room", (user) => {
      // console.log("join-user-room event received with user:", user.userId || user._id || user);
  if (!user) return;

const userId =user._id || user.userId || user;

  if (!userId) return;
  // console.log("Joining user room for userId:1", userId);

  socket.data.userId = userId.toString();
  socket.join(`user:${userId}`);

  console.log(`Socket ${socket.id} joined user room: user:${userId}`);
});

socket.on("join-chat", (chat) => {
  if (!chat) return;

  const chatId = chat._id || chat.chatId || chat;

  if (!chatId) return;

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