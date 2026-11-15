// Disposable browser-test backend. Never loads .env or connects to an existing database.
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import User from '../../model/user.model.js';
import Subscription from '../../model/subscription.model.js';
import { NvOrganization } from '../../model/novyaOrg.model.js';
import { ensurePlanVersion } from '../../utils/novyaEntitlements.js';
import { protect } from '../../middleware/auth.middleware.js';
import { login } from '../../controller/auth.controller.js';
import publicSites from '../../route/novyaPublicSites.route.js';
import { createWebsiteBuilderRouter } from '../../route/businessWebsiteBuilder.route.js';

process.env.OPENAI_API_KEY = 'fixture-only-never-sent-to-a-provider';
process.env.WEB_BUILDER_MODEL = 'gpt-4.1';
process.env.JWT_ACCESS_SECRET = 'browser-test-only-access-secret';
process.env.JWT_REFRESH_SECRET = 'browser-test-only-refresh-secret';
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
await mongoose.connect(db.getUri());
await Promise.all(Object.values(mongoose.models).map(model => model.init()));
const owner = await User.create({ name: 'Test Owner', email: 'builder@example.invalid', password: 'test-only-password', role: 'business_owner', verificationInfo: { verified: true } });
const org = await NvOrganization.create({ org_code: 'BROWSER-TEST', owner_id: owner._id, name: 'Test Studio', status: 'active' });
const plan = await ensurePlanVersion('pro');
await Subscription.create({ owner_id: owner._id, org_id: org._id, planVersion_id: plan._id, status: 'active' });
const app = express(); app.use(express.json());
app.use('/api/v1/public-sites', publicSites);
app.get('/health', (_req, res) => res.json({ ready: true }));
app.post('/api/v1/auth/login', login);
app.use('/api/v1/business/website-builder', protect, createWebsiteBuilderRouter({ uploadImage: async () => ({ secure_url: 'https://assets.example.invalid/website-test.png', public_id: 'fixture/test', width: 1, height: 1 }), generate: async () => ({ title: 'Home', html: '<main><h1>Welcome to Test Studio</h1><p>Your next chapter starts here.</p></main><script>window.parent.compromised=true</script>', css: 'body{font-family:system-ui;background:#fff;color:#18202c}main{padding:64px}main > h1{font-weight:700}@media (width < 2000px){main > h1{letter-spacing:-1px}}' }) }));
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
const server = app.listen(4311, '127.0.0.1');
async function stop() { server.close(); await mongoose.disconnect(); await db.stop(); process.exit(0); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
