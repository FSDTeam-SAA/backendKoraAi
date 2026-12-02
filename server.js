// Must stay first: routes every Mongoose model to Postgres (Supabase) before any model file loads.
import "./utils/pg/register.js";
import "./utils/cron.js";
import "dotenv/config";
import express from "express";
import cors from "cors";
import { getPrisma, disconnectPrisma } from "./config/prisma.js";
import cookieParser from "cookie-parser";
import { createServer } from "http";
import { Server } from "socket.io";

import router from "./mainroute/index.js";
import globalErrorHandler from "./middleware/globalErrorHandler.js";
import notFound from "./middleware/notFound.js";
import { initSocket } from "./utils/socket.js";
import { stripeWebhook } from "./controller/subscription.controller.js";
import {startNovyaWorkers} from './utils/novyaWorkers.js';

const app = express();

app.set("trust proxy", process.env.TRUST_PROXY === '1' ? 1 : false);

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
  "https://supporter-dashboard-kora-ai.vercel.app",
  "http://localhost:3004", // supporter-dashboard
  "http://localhost:3005", // developer-dashboard
  "http://localhost:3007", // front-desk-dashboard
  ...(process.env.FRONT_DESK_DASHBOARD_URL ? [process.env.FRONT_DESK_DASHBOARD_URL] : []),
  "http://localhost:3006", // hr-dashboard
  ...(process.env.HR_DASHBOARD_URL ? [process.env.HR_DASHBOARD_URL] : []),
  // Comma-separated extra origins, e.g. the self-hosted dashboards.
  ...(process.env.CORS_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean),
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

app.use(express.json({ limit: '1mb', verify:(req,_res,body)=>{req.rawBody=body;} }));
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

try{
  if(!process.env.JWT_ACCESS_SECRET||!process.env.JWT_REFRESH_SECRET)throw new Error('JWT signing keys are required');
  if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL (Supabase Postgres) is required');
  await getPrisma().$connect();
  // Local dashboard reviews may run the API without dispatching queued automations.
  const stopWorkers=process.env.NOVYA_WORKERS_ENABLED === '0' ? () => {} : startNovyaWorkers();
  server.listen(PORT,()=>console.log(`Server is running on port ${PORT}`));
  for(const signal of['SIGINT','SIGTERM'])process.once(signal,()=>{stopWorkers();server.close(async()=>{await disconnectPrisma();process.exit(0);});});
}catch(error){console.error('Backend startup failed:',error.message);process.exit(1);}
