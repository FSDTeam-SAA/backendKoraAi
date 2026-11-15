// import express from "express";
// import {
//   getProviderInbox,
//   getProviderMessageDetails,
//   sendProviderEmail,
// } from "../controller/emailProvider.controller.js";
// import { protect } from "../middleware/auth.middleware.js";

// const router = express.Router();

// router.post("/send-email", protect, sendProviderEmail);
// router.get("/inbox", protect, getProviderInbox);
// router.get("/inbox/:messageId", protect, getProviderMessageDetails);

// export default router;



import express from "express";
import {
  initGmailOAuth,
  handleGmailCallback,
  initOutlookOAuth,
  sendProviderEmail,
  getProviderInbox,
  getProviderMessageDetails,
  deleteProviderMessage,
  getProviderStatus,
} from "../controller/emailProvider.controller.js";

import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// OAuth
router.get("/gmail/init", protect, initGmailOAuth);
router.get("/gmail/callback", handleGmailCallback);

router.get("/outlook/init", protect, initOutlookOAuth);

// Email
router.post("/send-email", protect, sendProviderEmail);
router.get("/inbox", protect, getProviderInbox);
router.get("/inbox/:messageId", protect, getProviderMessageDetails);
router.delete("/inbox/:messageId", protect, deleteProviderMessage);
router.post("/gmail/send-email", protect, sendProviderEmail);
router.get("/gmail/status", protect, getProviderStatus);
router.get("/gmail/inbox", protect, getProviderInbox);
router.get("/gmail/inbox/:messageId", protect, getProviderMessageDetails);

export default router;
