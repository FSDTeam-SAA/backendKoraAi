import express from 'express';
import { getBusinessLive, getBusinessLiveSession, businessLiveAction } from '../controller/businessLive.controller.js';
const router = express.Router();
router.get('/', getBusinessLive);
router.get('/sessions/:id', getBusinessLiveSession);
router.post('/sessions/:id/actions', businessLiveAction);
export default router;
