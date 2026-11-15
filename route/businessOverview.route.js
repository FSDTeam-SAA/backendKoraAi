import express from 'express';
import { getOverview, searchOverview, overviewChat } from '../controller/businessOverview.controller.js';
const router = express.Router();
router.get('/', getOverview);
router.get('/search', searchOverview);
router.post('/chat', overviewChat);
export default router;
