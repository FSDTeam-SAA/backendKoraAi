import "./utils/cron.js";
import "dotenv/config";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import cookieParser from "cookie-parser";
import { createServer } from "http";
import { Server } from "socket.io";

import router from "./mainroute/index.js";
import globalErrorHandler from "./middleware/globalErrorHandler.js";
import notFound from "./middleware/notFound.js";
import { initSocket } from "./utils/socket.js";
import { stripeWebhook } from "./controller/subscription.controller.js";

const app = express();

app.set("trust proxy", true);

const server = createServer(app);

// const allowedOrigins = [
//   process.env.CLIENT_URL || "http://localhost:3000",
  
// ];

// const allowedOrigins = [
//   "http://localhost:3000", // 👈 এটা add করো
//   "http://localhost:3001", // 👈 এটা add করো
//   "http://localhost:3002", // 👈 এটা add করো
//   "http://localhost:3003", // 👈 এটা add করো
//   "https://admin-dashboard-kora-ai.vercel.app", // 👈 এটা add করো
//   "https://sale-partner-dashboard-kora-ai.vercel.app", // 👈 এটা add করো
//   "https://business-owner-dashboard-kora-ai.vercel.app", // 👈 এটা add করো
// ];


const allowedOrigins = [
  "http://localhost:3000", // 👈 এটা add করো
  "http://localhost:3001", // 👈 এটা add করো
  "http://localhost:3002", // 👈 এটা add করো
  "http://localhost:3003", // 👈 এটা add করো
  "https://admin-dashboard-kora-ai.vercel.app", // 👈 এটা add করো
  // 👇 TODO: marketing/pricing site-er real domain বসাও — না হলে CORS block করবে
  "https://kora-ai-marketing-site.vercel.app",
  "https://sale-partner-dashboard-kora-ai.vercel.app", // 👈 এটা add করো
  "https://business-owner-dashboard-kora-ai.vercel.app", // 👈 এটা add করো
];

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  },
});

initSocket(io);

// middlewares
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  })
);

// Stripe webhook needs the raw request body for signature verification,
// so it MUST be registered before the JSON body parser below.
app.post(
  "/api/v1/webhook/stripe",
  express.raw({ type: "application/json" }),
  stripeWebhook
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use("/public", express.static("public"));

// routes
app.use("/api/v1", router);

// test route
app.get("/", (req, res) => {
  res.send("Server is running...!!");
});

// error handlers
app.use(notFound);
app.use(globalErrorHandler);

const PORT = process.env.PORT || 5000;

server.listen(PORT, async () => {
  console.log(`Server is running on port ${PORT}`);

  try {
    await mongoose.connect(process.env.MONGO_DB_URL);
    console.log("MongoDB connected");
  } catch (err) {
    console.error("MongoDB connection error:", err);
    process.exit(1);
  }
});