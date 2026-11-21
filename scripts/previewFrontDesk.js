// Disposable preview only: no dotenv import and no connection to a configured database.
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { seedDesk } from '../tests/front-desk.fixture.js';
import desk from '../route/frontDeskExperience.route.js';
import shifts from '../route/novyaDesk.route.js';
import finance from '../route/novyaBusinessFinance.route.js';
import auth from '../route/auth.route.js';
import { protect } from '../middleware/auth.middleware.js';
import { NvDeskShift } from '../model/novyaBusiness.model.js';
process.env.JWT_ACCESS_SECRET = 'isolated-front-desk-preview-access';
process.env.JWT_REFRESH_SECRET = 'isolated-front-desk-preview-refresh';
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
await mongoose.connect(db.getUri());
await Promise.all(Object.values(mongoose.models).map(m => m.init()));
const f = await seedDesk();
await NvDeskShift.create({ org_id: f.org._id, location_id: f.location, operator_id: f.operator._id, deviceId: 'isolated-preview-station' });
const app = express(); app.use(cors({ origin: ['http://localhost:3017', 'http://127.0.0.1:3017'], credentials: true })); app.use(express.json());
app.use('/api/v1/auth', auth); app.use('/api/v1/front-desk', protect, desk); app.use('/api/v1/business/desk', protect, shifts); app.use('/api/v1/business/finance', protect, finance);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
const server = app.listen(5017, () => console.log('Disposable Front Desk preview API ready on 5017; desk@preview.example.invalid / Preview-Only-12345'));
async function stop() { server.close(); await mongoose.disconnect(); await db.stop(); process.exit(0); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
