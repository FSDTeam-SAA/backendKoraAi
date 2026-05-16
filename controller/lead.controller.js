import mongoose from "mongoose";
import httpStatus from "http-status";
import Deal from "../model/deal.model.js";
import Lead from "../model/lead.model.js";
import Customer from "../model/customer.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import ai from "../utils/gemini.js";

export const createLead = catchAsync(async (req, res) => {
  const { name, email, phone, company, source, territory_id, estimatedValue, notes } = req.body;
  const userId = req.user._id;

  // Validate required fields
  if (!name || !email) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: name and email must be provided"
    );
  }

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid email format");
  }

  // Check for duplicate lead
  const existingLead = await Lead.findOne({ email });
  if (existingLead) {
    throw new AppError(httpStatus.CONFLICT, "Lead with this email already exists");
  }

  // Validate territory ID if provided
  if (territory_id && !mongoose.Types.ObjectId.isValid(territory_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Validate estimated value
  if (estimatedValue && (isNaN(estimatedValue) || estimatedValue < 0)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Estimated value must be a positive number");
  }

  // Sanitize inputs
  const sanitizedData = {
    name: name.trim(),
    email: email.toLowerCase().trim(),
    phone: phone?.trim(),
    company: company?.trim(),
    source: source || "manual",
    territory_id: territory_id || null,
    estimatedValue: estimatedValue || 0,
    notes: notes?.trim(),
    owner_id: userId,
    status: "new",
    score: 0
  };

  // Create lead
  const lead = await Lead.create(sanitizedData);

  // Populate lead data
  const populatedLead = await Lead.findById(lead._id)
    .populate("owner_id", "name email")
    .populate("territory_id", "name region");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Lead created successfully",
    data: populatedLead
  });
});

export const getAllLeads = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, source, territory_id, search = "" } = req.query;
  const userId = req.user._id;
  const userRole = req.user.role;

  // Build filter object
  const filter = {};
  
  // Role-based filtering
  if (userRole === "sale_partner") {
    filter.owner_id = userId;
  }
  
  // Additional filters
  if (status) {
    const validStatuses = ["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost"];
    if (!validStatuses.includes(status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Status must be one of: ${validStatuses.join(", ")}`
      );
    }
    filter.status = status;
  }
  
  if (source) {
    filter.source = source;
  }
  
  if (territory_id) {
    if (!mongoose.Types.ObjectId.isValid(territory_id)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
    }
    filter.territory_id = territory_id;
  }
  
  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
      { company: { $regex: search, $options: "i" } },
      { phone: { $regex: search, $options: "i" } }
    ];
  }

  // Calculate pagination
  const skip = (Number(page) - 1) * Number(limit);

  // Fetch data in parallel
  const [leads, total, statusOverview, valueStats] = await Promise.all([
    Lead.find(filter)
      .populate("owner_id", "name email")
      .populate("territory_id", "name region")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Lead.countDocuments(filter),
    Lead.aggregate([
      { $match: userRole === "sale_partner" ? { owner_id: userId } : {} },
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ]),
    Lead.aggregate([
      { $match: userRole === "sale_partner" ? { owner_id: userId } : {} },
      {
        $group: {
          _id: null,
          totalEstimatedValue: { $sum: "$estimatedValue" },
          averageScore: { $avg: "$score" }
        }
      }
    ])
  ]);

  // Prepare overview data
  const overview = {
    byStatus: statusOverview,
    totalEstimatedValue: valueStats[0]?.totalEstimatedValue || 0,
    averageScore: Math.round(valueStats[0]?.averageScore || 0),
    totalLeads: total
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Leads fetched successfully",
    data: leads,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
      overview
    }
  });
});

export const getLeadById = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid lead ID");
  }

  // Find lead with populated data
  const lead = await Lead.findById(id)
    .populate("owner_id", "name email profileImage")
    .populate("territory_id", "name region manager")
    .populate("converted_to_customer_id", "name email phone");

  // Check if lead exists
  if (!lead) {
    throw new AppError(httpStatus.NOT_FOUND, "Lead not found");
  }

  // Get lead activity history
  const activityHistory = await Lead.aggregate([
    { $match: { _id: lead._id } },
    { $project: { createdAt: 1, updatedAt: 1, status: 1 } }
  ]);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Lead fetched successfully",
    data: {
      ...lead.toObject(),
      activityHistory
    }
  });
});

export const updateLead = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid lead ID");
  }

  // Check if lead exists
  const existingLead = await Lead.findById(id);
  if (!existingLead) {
    throw new AppError(httpStatus.NOT_FOUND, "Lead not found");
  }

  // Validate email if being updated
  if (updateData.email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(updateData.email)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid email format");
    }
    
    const duplicateLead = await Lead.findOne({
      email: updateData.email.toLowerCase().trim(),
      _id: { $ne: id }
    });
    if (duplicateLead) {
      throw new AppError(httpStatus.CONFLICT, "Another lead with this email already exists");
    }
  }

  // Validate territory ID if provided
  if (updateData.territory_id && !mongoose.Types.ObjectId.isValid(updateData.territory_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Validate estimated value
  if (updateData.estimatedValue && (isNaN(updateData.estimatedValue) || updateData.estimatedValue < 0)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Estimated value must be a positive number");
  }

  // Sanitize inputs
  if (updateData.name) updateData.name = updateData.name.trim();
  if (updateData.email) updateData.email = updateData.email.toLowerCase().trim();
  if (updateData.phone) updateData.phone = updateData.phone.trim();
  if (updateData.company) updateData.company = updateData.company.trim();
  if (updateData.notes) updateData.notes = updateData.notes.trim();

  // Update lead
  const lead = await Lead.findByIdAndUpdate(
    id,
    updateData,
    { new: true, runValidators: true }
  )
    .populate("owner_id", "name email")
    .populate("territory_id", "name region");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Lead updated successfully",
    data: lead
  });
});

export const deleteLead = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid lead ID");
  }

  // Find lead
  const lead = await Lead.findById(id);
  if (!lead) {
    throw new AppError(httpStatus.NOT_FOUND, "Lead not found");
  }

  // Check if lead is already converted
  if (lead.converted_to_customer_id) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot delete a lead that has been converted to a customer"
    );
  }

  // Check if lead has associated deals
  const hasDeals = await Deal.findOne({ lead_id: id });
  if (hasDeals) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot delete a lead with associated deals"
    );
  }

  // Delete lead
  await Lead.findByIdAndDelete(id);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Lead deleted successfully",
    data: null
  });
});

export const changeLeadStatus = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid lead ID");
  }

  // Validate status
  const validStatuses = ["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost"];
  if (!status || !validStatuses.includes(status)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Status must be one of: ${validStatuses.join(", ")}`
    );
  }

  // Find lead
  const lead = await Lead.findById(id);
  if (!lead) {
    throw new AppError(httpStatus.NOT_FOUND, "Lead not found");
  }

  // Store old status for tracking
  const oldStatus = lead.status;

  // Update status
  lead.status = status;
  
  // Add to timeline
  if (!lead.timeline) lead.timeline = [];
  lead.timeline.push({
    status: status,
    changedAt: new Date(),
    changedBy: req.user._id,
    oldStatus: oldStatus
  });

  // If status is won or lost, set closed date
  if (status === "won" || status === "lost") {
    lead.closedAt = new Date();
  }

  await lead.save();

  // Populate lead data
  const populatedLead = await Lead.findById(lead._id)
    .populate("owner_id", "name email");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `Lead status changed from ${oldStatus} to ${status} successfully`,
    data: populatedLead,
    meta: {
      oldStatus,
      newStatus: status,
      changedAt: new Date()
    }
  });
});

// export const generateLeads = catchAsync(async (req, res) => {
//   const { location, businessType, radius = "10km", generateCount = 5 } = req.body;
//   const userId = req.user._id;

//   // Validate required fields
//   if (!location || !businessType) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "Location and businessType are required"
//     );
//   }

//   // Validate count
//   const count = Math.min(generateCount, 20); // Max 20 leads per generation

//   // Build AI prompt
//   const prompt = `Generate ${count} realistic ${businessType} business leads in ${location} within ${radius} radius.
//   Return ONLY a valid JSON array, no markdown, no additional text.
//   Each object must have exactly these fields:
//   - name (full name)
//   - company (business name)
//   - email (professional email format)
//   - phone (phone number with country code)
//   - address (complete address)
//   - website (business website URL)
//   - rating (number between 1-5)
//   - businessType (exactly: ${businessType})
  
//   Make the data realistic and varied.`;

//   let generatedLeads = [];
//   let usedFallback = false;

//   try {
//     // Generate leads using AI
//     const response = await ai.models.generateContent({
//       model: "gemini-2.0-flash",
//       contents: prompt
//     });

//     let text = response.text().trim();
//     text = text.replace(/```json|```/g, "").trim();
    
//     const parsedLeads = JSON.parse(text);

//     if (!Array.isArray(parsedLeads)) {
//       throw new Error("AI response is not an array");
//     }

//     // Prepare leads for insertion
//     const leadsToInsert = parsedLeads.slice(0, count).map(lead => ({
//       name: lead.name?.trim(),
//       email: lead.email?.toLowerCase().trim(),
//       phone: lead.phone?.trim(),
//       company: lead.company?.trim(),
//       address: lead.address?.trim(),
//       website: lead.website?.trim(),
//       rating: lead.rating || Math.floor(Math.random() * 5) + 1,
//       businessType: businessType,
//       source: "lead_generator",
//       owner_id: userId,
//       status: "new",
//       score: Math.floor(Math.random() * 40) + 60, // Random score between 60-100
//       estimatedValue: Math.floor(Math.random() * 5000) + 500 // Random value 500-5500
//     }));

//     generatedLeads = await Lead.insertMany(leadsToInsert);
//   } catch (error) {
//     console.error("AI lead generation failed:", error.message);
//     usedFallback = true;

//     // Fallback: Create demo leads
//     const demoLeads = [];
//     for (let i = 1; i <= count; i++) {
//       demoLeads.push({
//         name: `Demo Lead ${i}`,
//         email: `demo${i}@example.com`,
//         phone: `+123456789${i}`,
//         company: `${businessType} ${i}`,
//         address: `${location}, Main Street ${i}`,
//         source: "lead_generator",
//         owner_id: userId,
//         status: "new",
//         score: Math.floor(Math.random() * 40) + 60,
//         businessType: businessType,
//         estimatedValue: Math.floor(Math.random() * 5000) + 500
//       });
//     }
//     generatedLeads = await Lead.insertMany(demoLeads);
//   }

//   // Send response
//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: `${generatedLeads.length} leads generated ${usedFallback ? "(using demo data)" : "using AI"}`,
//     data: generatedLeads,
//     meta: {
//       generated: generatedLeads.length,
//       location,
//       businessType,
//       radius,
//       usedAI: !usedFallback
//     }
//   });
// });

export const convertLeadToCustomer = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { owner_id } = req.body;
  const userId = req.user._id;
  const userRole = req.user.role;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid lead ID");
  }

  // Find lead
  const lead = await Lead.findById(id);
  if (!lead) {
    throw new AppError(httpStatus.NOT_FOUND, "Lead not found");
  }

  // Check if already converted
  if (lead.converted_to_customer_id) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Lead has already been converted to a customer"
    );
  }

  // Check if lead status allows conversion
  if (lead.status !== "won" && lead.status !== "qualified") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Lead must be in 'won' or 'qualified' status to convert. Current status: ${lead.status}`
    );
  }

  // Determine owner and partner
  const customerOwnerId = userRole === "business_owner" ? userId : (owner_id || userId);
  const partnerId = userRole === "sale_partner" ? userId : null;

  // Create customer from lead data
  const customer = await Customer.create({
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    address: lead.address,
    notes: lead.notes,
    owner_id: customerOwnerId,
    partner_id: partnerId,
    source: lead.source,
    tags: ["converted_from_lead"],
    status: "active"
  });

  // Update lead with conversion info
  lead.status = "won";
  lead.converted_to_customer_id = customer._id;
  lead.convertedAt = new Date();
  await lead.save();

  // Create a deal if estimated value exists
  let deal = null;
  if (lead.estimatedValue > 0 && partnerId) {
    const commissionRate = 20; // Default commission rate
    const commission = (lead.estimatedValue * commissionRate) / 100;
    
    deal = await Deal.create({
      partner_id: partnerId,
      customer_id: customer._id,
      lead_id: lead._id,
      amount: lead.estimatedValue,
      commission,
      commissionRate,
      status: "won",
      closedAt: new Date()
    });
  }

  // Populate response data
  const populatedLead = await Lead.findById(lead._id)
    .populate("converted_to_customer_id", "name email phone");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Lead converted to customer successfully",
    data: {
      lead: populatedLead,
      customer,
      deal
    },
    meta: {
      conversionDate: new Date(),
      dealCreated: !!deal
    }
  });
});


//OPTIONAL

export const generateLeads = catchAsync(async (req, res) => {
  const { location, businessType, radius = "10km", generateCount = 5 } = req.body;
  const userId = req.user._id;

  // Validate required fields
  if (!location || !businessType) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Location and businessType are required"
    );
  }

  // Validate count
  const count = Math.min(generateCount, 20); // Max 20 leads per generation

  // Build AI prompt
  const prompt = `Generate ${count} realistic ${businessType} business leads in ${location} within ${radius} radius.
  Return ONLY a valid JSON array, no markdown, no additional text.
  Each object must have exactly these fields:
  - name (full name)
  - company (business name)
  - email (professional email format)
  - phone (phone number with country code)
  - address (complete address)
  - website (business website URL)
  - rating (number between 1-5)
  - businessType (exactly: ${businessType})
  
  Make the data realistic and varied.`;

  let generatedLeads = [];
  let usedFallback = false;

  try {
    // Generate leads using AI
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: prompt
    });

    let text = response.text().trim();
    text = text.replace(/```json|```/g, "").trim();
    
    const parsedLeads = JSON.parse(text);

    if (!Array.isArray(parsedLeads)) {
      throw new Error("AI response is not an array");
    }

    // Prepare leads for insertion
    const leadsToInsert = parsedLeads.slice(0, count).map(lead => ({
      name: lead.name?.trim(),
      email: lead.email?.toLowerCase().trim(),
      phone: lead.phone?.trim(),
      company: lead.company?.trim(),
      address: lead.address?.trim(),
      website: lead.website?.trim(),
      rating: lead.rating || Math.floor(Math.random() * 5) + 1,
      businessType: businessType,
      source: "lead_generator",
      owner_id: userId,
      status: "new",
      score: Math.floor(Math.random() * 40) + 60, // Random score between 60-100
      estimatedValue: Math.floor(Math.random() * 5000) + 500 // Random value 500-5500
    }));

    generatedLeads = await Lead.insertMany(leadsToInsert);
  } catch (error) {
    console.error("AI lead generation failed:", error.message);
    usedFallback = true;

    // Fallback: Create demo leads
    const demoLeads = [];
    for (let i = 1; i <= count; i++) {
      demoLeads.push({
        name: `Demo Lead ${i}`,
        email: `demo${i}@example.com`,
        phone: `+123456789${i}`,
        company: `${businessType} ${i}`,
        address: `${location}, Main Street ${i}`,
        source: "lead_generator",
        owner_id: userId,
        status: "new",
        score: Math.floor(Math.random() * 40) + 60,
        businessType: businessType,
        estimatedValue: Math.floor(Math.random() * 5000) + 500
      });
    }
    generatedLeads = await Lead.insertMany(demoLeads);
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `${generatedLeads.length} leads generated ${usedFallback ? "(using demo data)" : "using AI"}`,
    data: generatedLeads,
    meta: {
      generated: generatedLeads.length,
      location,
      businessType,
      radius,
      usedAI: !usedFallback
    }
  });
});

// Get lead analytics and insights
export const getLeadAnalytics = catchAsync(async (req, res) => {
  const userId = req.user._id;
  const userRole = req.user.role;

  const matchStage = userRole === "sale_partner" 
    ? { $match: { owner_id: userId } }
    : { $match: {} };

  const [conversionRate, leadBySource, leadByStatus] = await Promise.all([
    Lead.aggregate([
      matchStage,
      {
        $group: {
          _id: null,
          totalLeads: { $sum: 1 },
          convertedLeads: {
            $sum: { $cond: [{ $ne: ["$converted_to_customer_id", null] }, 1, 0] }
          }
        }
      },
      {
        $project: {
          conversionRate: {
            $multiply: [
              { $divide: ["$convertedLeads", "$totalLeads"] },
              100
            ]
          }
        }
      }
    ]),
    Lead.aggregate([
      matchStage,
      { $group: { _id: "$source", count: { $sum: 1 } } }
    ]),
    Lead.aggregate([
      matchStage,
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ])
  ]);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Lead analytics fetched successfully",
    data: {
      conversionRate: conversionRate[0]?.conversionRate || 0,
      leadBySource,
      leadByStatus
    }
  });
});

// Bulk update lead status
export const bulkUpdateLeadStatus = catchAsync(async (req, res) => {
  const { leadIds, status } = req.body;

  // Validate input
  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "leadIds array is required");
  }

  if (leadIds.length > 100) {
    throw new AppError(httpStatus.BAD_REQUEST, "Maximum 100 leads per bulk update");
  }

  // Validate status
  const validStatuses = ["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost"];
  if (!status || !validStatuses.includes(status)) {
    throw new AppError(httpStatus.BAD_REQUEST, `Invalid status. Must be one of: ${validStatuses.join(", ")}`);
  }

  // Validate all IDs
  for (const id of leadIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError(httpStatus.BAD_REQUEST, `Invalid lead ID: ${id}`);
    }
  }

  // Update leads
  const result = await Lead.updateMany(
    { _id: { $in: leadIds } },
    { 
      $set: { 
        status,
        updatedAt: new Date()
      }
    }
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `${result.modifiedCount} leads updated to status: ${status}`,
    data: {
      modifiedCount: result.modifiedCount,
      matchedCount: result.matchedCount,
      status
    }
  });
});
