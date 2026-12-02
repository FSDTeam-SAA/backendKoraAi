// Preload for one-off scripts written against Mongoose (seeds, provisioning, verification):
//   node --import ./utils/pg/scriptRuntime.js scripts/seedPricingPlans.js
// Models become Postgres-backed and mongoose.connect()/disconnect() open/close the Prisma client.
import "./register.js";
import "dotenv/config";
import mongoose from "mongoose";
import { disconnectPrisma, getPrisma } from "../../config/prisma.js";

mongoose.connect = async () => { await getPrisma().$connect(); return mongoose; };
mongoose.disconnect = async () => { await disconnectPrisma(); };
mongoose.connection.close = async () => { await disconnectPrisma(); };
