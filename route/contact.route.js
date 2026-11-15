import express from "express";
import {
  createContactMessage,
  getAllContactMessages,
  getSingleContactMessage,
  updateContactMessageStatus,
  deleteContactMessage,
} from "../controller/contact.controller.js";

const router = express.Router();

router.post("/", createContactMessage);

router.get("/", getAllContactMessages);
router.get("/:id", getSingleContactMessage);
router.patch("/:id/status", updateContactMessageStatus);
router.delete("/:id", deleteContactMessage);

export default router;