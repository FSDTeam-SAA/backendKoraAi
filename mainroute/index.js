import express from "express";

import authRoute from "../route/auth.route.js";
import userRoute from "../route/user.route.js";
import workRoute from "../route/work.route.js";
import chatRoute from "../route/chat.route.js";
import messageRoute from "../route/message.route.js";
import mailRoute from "../route/mail.route.js";
import callRoute from "../route/call.route.js";
import folderRoute from "../route/folder.route.js";
import appointmentRoute from "../route/appointment.route.js";
import notificationRoute from "../route/notification.route.js";
import aiDataRoutes from "../route/aidatastore.route.js";
import contactRoutes from "../route/contact.route.js";


import adminRoute          from "../route/admin.route.js";
import salePartnerRoute    from "../route/salePartner.route.js";
import territoryRoute      from "../route/territory.route.js";
import customerRoute       from "../route/customer.route.js";
import leadRoute           from "../route/lead.route.js";
import dealRoute           from "../route/deal.route.js";
import employeeRoute       from "../route/employee.route.js";
// import appointmentdashboardRoute    from "../route/appointmentdashboard.route.js";
import freeSlotRoute       from "../route/freeSlot.route.js";
import calendarRoute       from "../route/calendar.route.js";
import inboxRoute          from "../route/inbox.route.js";
import novyaRouter from "../route/novya.route.js";
// import notificationRoute   from "../route/notification.route.js";
import accountingRoute     from "../route/accounting.route.js";
import earningRoute        from "../route/earning.route.js";
import salesAnalyticsRoute from "../route/salesAnalytics.route.js";
import supportTicketRoute  from "../route/supportTicket.route.js";
import requestRoute        from "../route/request.route.js";
import approvalRoute       from "../route/approval.route.js";
import workflowRoute       from "../route/workflow.route.js";
import activityRoute       from "../route/activity.route.js";
// import websiteRoute        from "../route/website.route.js";
import koraGoRoute         from "../route/koraGo.route.js";
import koraAssistantRoute  from "../route/koraAssistant.route.js";
import koraAgentRoute      from "../route/koraAgent.route.js";
import serviceRoute        from "../route/service.route.js";
import subscriptionRoute   from "../route/subscription.route.js";
import notifyRoute   from "../route/notify.route.js";
import emailProviderRoute from "../route/emailProvider.route.js";
import {protect, requirePasswordChanged} from '../middleware/auth.middleware.js';
import {requirePermission} from '../utils/novyaPermissions.js';
import businessRouter from '../route/novyaBusiness.route.js';
import staffRouter from '../route/novyaStaff.route.js';
import salesExperienceRouter from '../route/salesExperience.route.js';
import supportExperienceRouter from '../route/supportExperience.route.js';
import developerExperienceRouter from '../route/developerExperience.route.js';
import learnRouter from '../route/novyaLearn.route.js';
import publicBookingRouter from '../route/novyaPublicBooking.route.js';
import portalRouter from '../route/novyaPortal.route.js';
import providerEvents from '../route/novyaProviderEvents.route.js';
import mfa from '../route/novyaMfa.route.js';
import publicSites from '../route/novyaPublicSites.route.js';
import mobile from '../route/novyaMobile.route.js';
import {legacyAdminBoundary} from '../middleware/legacyBoundaries.js';




import frontDeskExperienceRouter from '../route/frontDeskExperience.route.js';
import hrExperienceRouter from '../route/hrExperience.route.js';
const router = express.Router();
// Individually authenticated, tenant-scoped reception operations.
router.use('/front-desk',protect,requirePasswordChanged,frontDeskExperienceRouter);
router.use('/hr-experience',protect,requirePasswordChanged,hrExperienceRouter);
router.use('/sales-experience',protect,requirePasswordChanged,salesExperienceRouter);
router.use('/support-experience',protect,requirePasswordChanged,supportExperienceRouter);
router.use('/dev-experience',protect,requirePasswordChanged,developerExperienceRouter);
router.use('/business',protect,businessRouter);
router.use('/staff',protect,staffRouter);
router.use('/learn',protect,requirePermission('learn.read'),learnRouter);
router.use('/public-booking',publicBookingRouter);
router.use('/customer-portal',portalRouter);
router.use('/provider-events',providerEvents);
router.use('/security/mfa',protect,mfa);
router.use('/public-sites',publicSites);
router.use('/staff-mobile',protect,mobile);
router.use(['/partners','/territories','/deals','/earnings','/analytics','/support','/requests','/approvals','/workflows','/activity'],protect,legacyAdminBoundary);

router.use("/auth", authRoute);
router.use("/user", userRoute);
router.use("/work", workRoute);
router.use("/chat", chatRoute);
router.use("/message", messageRoute);
router.use("/mail", mailRoute);
router.use("/call", callRoute);
router.use("/folder", folderRoute);
// router.use("/appointment", appointmentRoute);
router.use("/notification", notificationRoute);
router.use("/ai-data", aiDataRoutes);


router.use("/admin", protect, requirePasswordChanged, requirePermission('platform.administer'), adminRoute);
router.use("/partners",        salePartnerRoute);
router.use("/territories",     territoryRoute);
router.use("/customers",       customerRoute);
router.use("/leads",           leadRoute);
router.use("/deals",           dealRoute);
router.use("/employees",       employeeRoute);
router.use("/appointments",    appointmentRoute);
router.use("/free-slots",      freeSlotRoute);
router.use("/calendar",        calendarRoute);
router.use("/inbox",           inboxRoute);
router.use("/",                emailProviderRoute);
router.use("/notifications",   notificationRoute);
router.use("/accounting",      accountingRoute);
router.use("/earnings",        earningRoute);
router.use("/analytics",       salesAnalyticsRoute);
router.use("/support",         supportTicketRoute);
router.use("/requests",        requestRoute);
router.use("/approvals",       approvalRoute);
router.use("/workflows",       workflowRoute);
router.use("/activity",        activityRoute);
router.use("/kora-go",         koraGoRoute);
router.use("/kora-assistant",  koraAssistantRoute);
router.use("/kora-agent",      koraAgentRoute);
router.use("/services",        serviceRoute);
router.use("/subscription",    subscriptionRoute);
router.use("/contacts", contactRoutes);
router.use("/notify", notifyRoute);
router.use("/chat-inbox", inboxRoute);
router.use("/novya", novyaRouter);


export default router;
