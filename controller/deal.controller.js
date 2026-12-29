import mongoose from "mongoose";
import httpStatus from "http-status";
import Deal from "../model/deal.model.js";
import Earning from "../model/earning.model.js";
import SalePartner from "../model/salePartner.model.js";
import Customer from "../model/customer.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

// A partner works only with their own deals; platform administrators see all.
const ownDeal = (req) => ({ _id: req.params.id, ...(req.user.role === "sale_partner" ? { partner_id: req.user._id } : {}) });

export const createDeal = catchAsync(async (req, res) => {
  const { customer_id, amount, notes } = req.body;
  const userId = req.user._id;

  // Validate required fields
  if (!customer_id || !amount) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: customer_id and amount must be provided"
    );
  }

  // Validate customer ID
  if (!mongoose.Types.ObjectId.isValid(customer_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer ID");
  }

  // Validate amount
  if (isNaN(amount) || amount <= 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "Amount must be a positive number");
  }

  // Find sale partner to get commission rate
  const partner = await SalePartner.findOne({ userId });
  if (!partner) {
    throw new AppError(httpStatus.NOT_FOUND, "Sale partner profile not found");
  }

  // Calculate commission
  if (!await Customer.exists({ _id: customer_id, partner_id: userId })) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  const commissionRate = partner.commissionRate || 20;
  const commission = (amount * commissionRate) / 100;

  // Create deal
  const deal = await Deal.create({
    partner_id: userId,
    customer_id,
    amount,
    commission,
    commissionRate,
    notes: notes?.trim(),
    status: "open"
  });

  // Populate deal data
  const populatedDeal = await Deal.findById(deal._id)
    .populate("customer_id", "name email phone")
    .populate("partner_id", "name email");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Deal created successfully",
    data: populatedDeal
  });
});

export const getAllDeals = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status } = req.query;
  const userId = req.user._id;
  const userRole = req.user.role;

  // Build filter object
  const filter = {};
  
  // Role-based filtering
  if (userRole === "sale_partner") {
    filter.partner_id = userId;
  }
  
  // Status filter
  if (status) {
    const validStatuses = ["open", "won", "lost"];
    if (!validStatuses.includes(status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Status must be one of: open, won, lost"
      );
    }
    filter.status = status;
  }

  // Calculate pagination
  const skip = (Number(page) - 1) * Number(limit);

  // Fetch deals and total count in parallel
  const [deals, total] = await Promise.all([
    Deal.find(filter)
      .populate("customer_id", "name email phone")
      .populate("partner_id", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Deal.countDocuments(filter)
  ]);

  // Calculate summary statistics
  const summary = {
    totalAmount: deals.reduce((sum, deal) => sum + deal.amount, 0),
    totalCommission: deals.reduce((sum, deal) => sum + deal.commission, 0),
    openDeals: deals.filter(d => d.status === "open").length,
    wonDeals: deals.filter(d => d.status === "won").length,
    lostDeals: deals.filter(d => d.status === "lost").length
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Deals fetched successfully",
    data: deals,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
      summary
    }
  });
});

export const getDealById = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid deal ID");
  }

  // Find deal with populated data
  const deal = await Deal.findOne(ownDeal(req))
    .populate("customer_id", "name email phone")
    .populate("partner_id", "name email");

  // Check if deal exists
  if (!deal) {
    throw new AppError(httpStatus.NOT_FOUND, "Deal not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Deal fetched successfully",
    data: deal
  });
});

export const updateDeal = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = Object.fromEntries(["amount", "notes"].filter((key) => req.body?.[key] !== undefined).map((key) => [key, req.body[key]]));

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid deal ID");
  }

  // Check if deal is already closed
  const existingDeal = await Deal.findOne(ownDeal(req));
  if (!existingDeal) {
    throw new AppError(httpStatus.NOT_FOUND, "Deal not found");
  }

  if (existingDeal.status !== "open") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot update a closed deal"
    );
  }

  // Validate amount if provided
  if (updateData.amount) {
    if (isNaN(updateData.amount) || updateData.amount <= 0) {
      throw new AppError(httpStatus.BAD_REQUEST, "Amount must be a positive number");
    }
    
    // Recalculate commission if amount changes
    const commissionRate = existingDeal.commissionRate || 20;
    updateData.commission = (updateData.amount * commissionRate) / 100;
  }

  // Trim string fields
  if (updateData.notes) {
    updateData.notes = updateData.notes.trim();
  }

  // Update deal
  const deal = await Deal.findByIdAndUpdate(
    id,
    updateData,
    { returnDocument: 'after', runValidators: true }
  )
    .populate("customer_id", "name email phone")
    .populate("partner_id", "name email");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Deal updated successfully",
    data: deal
  });
});

export const deleteDeal = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid deal ID");
  }

  // Check if deal is already closed
  const deal = await Deal.findById(id);
  if (!deal) {
    throw new AppError(httpStatus.NOT_FOUND, "Deal not found");
  }

  if (deal.status !== "open") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot delete a closed deal. Use archive instead."
    );
  }

  // Check if deal has associated earnings
  const earnings = await Earning.findOne({ deal_id: id });
  if (earnings) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot delete deal with associated earnings"
    );
  }

  // Delete deal
  await Deal.findByIdAndDelete(id);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Deal deleted successfully",
    data: null
  });
});

export const closeDeal = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { result } = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid deal ID");
  }

  // Validate result
  const validResults = ["won", "lost"];
  if (!result || !validResults.includes(result)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Result must be either 'won' or 'lost'"
    );
  }

  // Find deal
  const deal = await Deal.findOne(ownDeal(req));
  if (!deal) {
    throw new AppError(httpStatus.NOT_FOUND, "Deal not found");
  }

  // Check if deal is already closed
  const closedStatuses = ["won", "lost"];
  if (closedStatuses.includes(deal.status)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Deal is already closed with status: ${deal.status}`
    );
  }

  // Update deal status
  deal.status = result;
  deal.closedAt = new Date();
  await deal.save();

  // Handle won deal - create earnings and update partner stats
  if (result === "won") {
    // Create earning record
    await Earning.create({
      partner_id: deal.partner_id,
      deal_id: deal._id,
      customer_id: deal.customer_id,
      amount: deal.amount,
      commission: deal.commission,
      commissionRate: deal.commissionRate,
      status: "pending",
      earnedAt: new Date()
    });

    // Update sale partner statistics
    await SalePartner.findOneAndUpdate(
      { userId: deal.partner_id },
      { 
        $inc: { 
          dealsClosedCount: 1,
          totalEarnings: deal.commission
        } 
      }
    );
  }

  // Populate deal data for response
  const populatedDeal = await Deal.findById(deal._id)
    .populate("customer_id", "name email phone")
    .populate("partner_id", "name email");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `Deal marked as ${result} successfully`,
    data: populatedDeal,
    meta: {
      result,
      commission: result === "won" ? deal.commission : null,
      closedAt: deal.closedAt
    }
  });
});


//OPTIONAL
// Get deals by partner
export const getDealsByPartner = catchAsync(async (req, res) => {
  const { partnerId } = req.params;
  const { status } = req.query;

  // Validate partner ID
  if (!mongoose.Types.ObjectId.isValid(partnerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid partner ID");
  }

  // Build filter
  const filter = { partner_id: partnerId };
  if (status) {
    filter.status = status;
  }

  // Fetch deals
  const deals = await Deal.find(filter)
    .populate("customer_id", "name email phone")
    .sort({ createdAt: -1 });

  // Calculate partner stats
  const stats = {
    totalDeals: deals.length,
    totalAmount: deals.reduce((sum, d) => sum + d.amount, 0),
    totalCommission: deals.reduce((sum, d) => sum + d.commission, 0),
    wonDeals: deals.filter(d => d.status === "won").length,
    lostDeals: deals.filter(d => d.status === "lost").length,
    openDeals: deals.filter(d => d.status === "open").length
  };

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partner deals fetched successfully",
    data: deals,
    meta: { stats }
  });
});