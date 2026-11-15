import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import ai from "../utils/gemini.js";
import Appointment from "../model/appointment.model.js";
import Customer from "../model/customer.model.js";
import Lead from "../model/lead.model.js";
import Deal from "../model/deal.model.js";
import Employee from "../model/employee.model.js";
import Accounting from "../model/accounting.model.js";

// Build system prompt based on role + live context data
const buildSystemPrompt = (role, contextData) => {
  const base = `You are Kora, the AI assistant for KoraAI — an all-in-one barbershop and service business management platform.
You are helpful, concise, and business-focused. You understand the user's role and respond accordingly.
Never fabricate data. Use the provided context when available.
Today's date: ${new Date().toDateString()}
User role: ${role}`;

  const contexts = {
    business_owner: `
Context data:
- Today's appointments: ${contextData.todayAppointments || 0}
- Weekly appointments: ${contextData.weeklyAppointments || 0}
- Active employees: ${contextData.activeEmployees || 0}
- Revenue this month: €${contextData.monthlyRevenue || 0}
- Pending requests: ${contextData.pendingRequests || 0}`,
    sale_partner: `
Context data:
- Total leads: ${contextData.totalLeads || 0}
- Deals closed: ${contextData.dealsClosed || 0}
- Commission this month: €${contextData.monthlyCommission || 0}
- Active customers: ${contextData.activeCustomers || 0}`,
    admin: `
Context data:
- Total partners: ${contextData.totalPartners || 0}
- Total customers: ${contextData.totalCustomers || 0}
- Monthly revenue: $${contextData.monthlyRevenue || 0}
- Pending approvals: ${contextData.pendingApprovals || 0}`,
    employee: `
Context data:
- Your appointments today: ${contextData.todayAppointments || 0}
- Pending requests: ${contextData.pendingRequests || 0}`,
  };

  return base + (contexts[role] || "");
};

// Load context data based on role
const loadContextData = async (user) => {
  const data = {};
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  try {
    if (user.role === "business_owner") {
      const [todayApts, weekApts, employees, revenue] = await Promise.all([
        Appointment.countDocuments({
          owner_id: user._id,
          date_time: { $gte: today },
        }),
        Appointment.countDocuments({
          owner_id: user._id,
          date_time: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        }),
        Employee.countDocuments({ owner_id: user._id, status: "working" }),
        Accounting.aggregate([
          {
            $match: {
              owner_id: user._id,
              status: "paid",
              transaction_date: { $gte: monthStart },
            },
          },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
      ]);

      data.todayAppointments = todayApts;
      data.weeklyAppointments = weekApts;
      data.activeEmployees = employees;
      data.monthlyRevenue = revenue[0]?.total || 0;
    }

    if (user.role === "sale_partner") {
      const [leads, deals, customers] = await Promise.all([
        Lead.countDocuments({ owner_id: user._id }),
        Deal.countDocuments({ partner_id: user._id, status: "won" }),
        Customer.countDocuments({ partner_id: user._id, status: "active" }),
      ]);
      data.totalLeads = leads;
      data.dealsClosed = deals;
      data.activeCustomers = customers;
    }
  } catch {
    // context load failure is non-fatal
  }

  return data;
};

// In-memory conversation store per user (production → use Redis or DB)
const conversationStore = new Map();

// ─── sendMessage ──────────────────────────────────────────────────────────────
export const sendMessage = catchAsync(async (req, res) => {
  const { message } = req.body;
  const userId = req.user._id.toString();

  if (!message || !message.trim())
    throw new Error("Message is required");

  // Load or init conversation history for this user
  if (!conversationStore.has(userId)) {
    conversationStore.set(userId, []);
  }
  const history = conversationStore.get(userId);

  // Load context
  const contextData = await loadContextData(req.user);
  const systemPrompt = buildSystemPrompt(req.user.role, contextData);

  // Build messages array for Gemini
  const contents = [
    { role: "user", parts: [{ text: systemPrompt }] },
    { role: "model", parts: [{ text: "Understood! I am Kora, ready to help." }] },
    ...history.map((h) => ({
      role: h.role,
      parts: [{ text: h.content }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];

  const response = await ai.models.generateContent({
    model: "gemini-2.0-flash",
    contents,
  });

  const reply = response.text().trim();

  // Keep last 20 messages in memory
  history.push({ role: "user", content: message });
  history.push({ role: "model", content: reply });
  if (history.length > 40) history.splice(0, 2);
  conversationStore.set(userId, history);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Kora replied",
    data: {
      userMessage: message,
      koraReply: reply,
      timestamp: new Date(),
    },
  });
});

// ─── getConversationHistory ───────────────────────────────────────────────────
export const getConversationHistory = catchAsync(async (req, res) => {
  const userId = req.user._id.toString();
  const history = conversationStore.get(userId) || [];

  const formatted = [];
  for (let i = 0; i < history.length; i += 2) {
    formatted.push({
      userMessage: history[i]?.content || "",
      koraReply: history[i + 1]?.content || "",
      index: i / 2,
    });
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Conversation history fetched",
    data: formatted.reverse(),
  });
});

// ─── getSmartSuggestions ──────────────────────────────────────────────────────
export const getSmartSuggestions = catchAsync(async (req, res) => {
  const contextData = await loadContextData(req.user);
  const role = req.user.role;

  const prompt = `You are Kora AI assistant for a barbershop management app.
User role: ${role}
Context: ${JSON.stringify(contextData)}

Generate 4 smart, actionable, short suggestions/insights for this user right now.
Return ONLY a valid JSON array — no markdown, no explanation.
Format: [{"title":"...","message":"...","type":"info|warning|success|tip","icon":"calendar|revenue|lead|appointment"}]`;

  const response = await ai.models.generateContent({
    model: "gemini-2.0-flash",
    contents: prompt,
  });

  let text = response.text().trim().replace(/```json|```/g, "").trim();

  let suggestions;
  try {
    suggestions = JSON.parse(text);
  } catch {
    suggestions = [
      {
        title: "Review today's schedule",
        message: "Check your appointments to stay ahead.",
        type: "info",
        icon: "calendar",
      },
    ];
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Smart suggestions fetched",
    data: suggestions,
  });
});

// ─── clearHistory ─────────────────────────────────────────────────────────────
export const clearHistory = catchAsync(async (req, res) => {
  const userId = req.user._id.toString();
  conversationStore.delete(userId);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Conversation history cleared",
    data: null,
  });
});

// ─── getAssistantCapabilities ─────────────────────────────────────────────────
export const getAssistantCapabilities = catchAsync(async (req, res) => {
  const capabilities = {
    business_owner: [
      "Show today's and upcoming appointments",
      "Move or cancel an appointment",
      "Show weekly performance & revenue",
      "List employees and their schedules",
      "Generate business insights",
      "Answer questions about your accounting",
    ],
    sale_partner: [
      "Show leads and their status",
      "Summarize commission this month",
      "List top customers by spend",
      "Find leads that need follow-up",
      "Show earnings and payout status",
    ],
    admin: [
      "Show top performing partners",
      "Summarize platform revenue",
      "Find underperforming partners",
      "List leads that haven't been contacted",
      "Show pending approvals",
    ],
    employee: [
      "Show today's appointments",
      "Submit a time-off request",
      "Check schedule for the week",
    ],
  };

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Capabilities fetched",
    data: capabilities[req.user.role] || [],
  });
});
