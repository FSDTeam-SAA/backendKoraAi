import mongoose from "mongoose";
import httpStatus from "http-status";
import Territory from "../model/territory.model.js";
import Lead from "../model/lead.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

export const createTerritory = catchAsync(async (req, res) => {
  const { name, region, zipCodes, assigned_partner_id, description } = req.body;

  // Validate required fields
  if (!name || !region) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: name and region must be provided"
    );
  }

  // Check for duplicate territory name
  const existingTerritory = await Territory.findOne({ 
    name: { $regex: new RegExp(`^${name.trim()}$`, 'i') } 
  });
  
  if (existingTerritory) {
    throw new AppError(httpStatus.CONFLICT, "Territory with this name already exists");
  }

  // Validate assigned partner ID if provided
  if (assigned_partner_id && !mongoose.Types.ObjectId.isValid(assigned_partner_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid assigned partner ID");
  }

  // Validate zip codes if provided
  let validatedZipCodes = [];
  if (zipCodes && Array.isArray(zipCodes)) {
    validatedZipCodes = zipCodes.filter(zip => zip && zip.trim());
  }

  // Determine territory status
  const status = assigned_partner_id ? "active" : "unassigned";

  // Create territory
  const territory = await Territory.create({
    name: name.trim(),
    region: region.trim(),
    zipCodes: validatedZipCodes,
    assigned_partner_id: assigned_partner_id || null,
    description: description?.trim(),
    status,
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // Populate assigned partner if exists
  let populatedTerritory = territory;
  if (assigned_partner_id) {
    populatedTerritory = await Territory.findById(territory._id)
      .populate("assigned_partner_id", "name email phoneNumber");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Territory created successfully",
    data: populatedTerritory
  });
});

export const getAllTerritories = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, search = "" } = req.query;

  // Build filter object
  const filter = {};
  
  if (status) {
    const validStatuses = ["active", "unassigned", "inactive"];
    if (!validStatuses.includes(status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Status must be one of: ${validStatuses.join(", ")}`
      );
    }
    filter.status = status;
  }

  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { region: { $regex: search, $options: "i" } }
    ];
  }

  // Validate pagination
  const pageNum = Number(page);
  const limitNum = Number(limit);
  
  if (pageNum < 1 || limitNum < 1) {
    throw new AppError(httpStatus.BAD_REQUEST, "Page and limit must be positive numbers");
  }

  if (limitNum > 100) {
    throw new AppError(httpStatus.BAD_REQUEST, "Limit cannot exceed 100");
  }

  const skip = (pageNum - 1) * limitNum;

  // Fetch territories and total count
  const [territories, total] = await Promise.all([
    Territory.find(filter)
      .populate("assigned_partner_id", "name email phoneNumber profileImage")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Territory.countDocuments(filter)
  ]);

  // Get lead counts for each territory
  const territoriesWithStats = await Promise.all(
    territories.map(async (territory) => {
      const leadCount = await Lead.countDocuments({ territory_id: territory._id });
      const activeLeads = await Lead.countDocuments({ 
        territory_id: territory._id, 
        status: { $in: ["new", "contacted", "qualified"] } 
      });
      
      return {
        ...territory.toObject(),
        stats: {
          totalLeads: leadCount,
          activeLeads
        }
      };
    })
  );

  // Calculate summary statistics
  const summary = {
    totalTerritories: total,
    activeTerritories: territories.filter(t => t.status === "active").length,
    unassignedTerritories: territories.filter(t => t.status === "unassigned").length,
    assignedPartners: territories.filter(t => t.assigned_partner_id).length
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Territories fetched successfully",
    data: territoriesWithStats,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
      summary
    }
  });
});

export const getTerritoryById = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Find territory with populated data
  const territory = await Territory.findById(id)
    .populate("assigned_partner_id", "name email phoneNumber profileImage businessName");

  // Check if territory exists
  if (!territory) {
    throw new AppError(httpStatus.NOT_FOUND, "Territory not found");
  }

  // Get territory statistics
  const [leadCount, leadsByStatus, recentLeads] = await Promise.all([
    Lead.countDocuments({ territory_id: id }),
    Lead.aggregate([
      { $match: { territory_id: territory._id } },
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ]),
    Lead.find({ territory_id: id })
      .populate("owner_id", "name email")
      .sort({ createdAt: -1 })
      .limit(5)
  ]);

  // Get potential value of leads in territory
  const potentialValue = await Lead.aggregate([
    { $match: { territory_id: territory._id, status: { $ne: "lost" } } },
    { $group: { _id: null, totalValue: { $sum: "$estimatedValue" } } }
  ]);

  // Prepare response data
  const territoryData = {
    ...territory.toObject(),
    stats: {
      totalLeads: leadCount,
      leadsByStatus,
      potentialValue: potentialValue[0]?.totalValue || 0,
      recentLeads
    }
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Territory fetched successfully",
    data: territoryData
  });
});

export const updateTerritory = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Check if territory exists
  const existingTerritory = await Territory.findById(id);
  if (!existingTerritory) {
    throw new AppError(httpStatus.NOT_FOUND, "Territory not found");
  }

  // Check for duplicate name if updating
  if (updateData.name && updateData.name !== existingTerritory.name) {
    const duplicateTerritory = await Territory.findOne({
      name: { $regex: new RegExp(`^${updateData.name.trim()}$`, 'i') },
      _id: { $ne: id }
    });
    
    if (duplicateTerritory) {
      throw new AppError(httpStatus.CONFLICT, "Territory with this name already exists");
    }
    updateData.name = updateData.name.trim();
  }

  // Validate assigned partner ID if provided
  if (updateData.assigned_partner_id) {
    if (!mongoose.Types.ObjectId.isValid(updateData.assigned_partner_id)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid assigned partner ID");
    }
    
    // Auto-update status based on assignment
    updateData.status = "active";
  } else if (updateData.assigned_partner_id === null) {
    updateData.status = "unassigned";
  }

  // Validate zip codes if provided
  if (updateData.zipCodes && Array.isArray(updateData.zipCodes)) {
    updateData.zipCodes = updateData.zipCodes.filter(zip => zip && zip.trim());
  }

  // Sanitize string fields
  if (updateData.region) {
    updateData.region = updateData.region.trim();
  }
  if (updateData.description) {
    updateData.description = updateData.description.trim();
  }

  updateData.updatedAt = new Date();

  // Update territory
  const territory = await Territory.findByIdAndUpdate(
    id,
    updateData,
    { new: true, runValidators: true }
  ).populate("assigned_partner_id", "name email phoneNumber businessName");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Territory updated successfully",
    data: territory
  });
});

export const deleteTerritory = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Check if territory exists
  const territory = await Territory.findById(id);
  if (!territory) {
    throw new AppError(httpStatus.NOT_FOUND, "Territory not found");
  }

  // Check for associated leads
  const leadCount = await Lead.countDocuments({ territory_id: id });
  
  if (leadCount > 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Cannot delete territory with ${leadCount} associated leads. Reassign leads first.`
    );
  }

  // Check for active partner assignment
  if (territory.assigned_partner_id && territory.status === "active") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot delete territory with active partner assignment. Unassign partner first."
    );
  }

  // Delete territory
  await Territory.findByIdAndDelete(id);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Territory deleted successfully",
    data: null
  });
});

export const getTerritoryLeads = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { page = 1, limit = 10, status, sortBy = "createdAt", sortOrder = "desc" } = req.query;

  // Validate territory ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Check if territory exists
  const territory = await Territory.findById(id);
  if (!territory) {
    throw new AppError(httpStatus.NOT_FOUND, "Territory not found");
  }

  // Build filter
  const filter = { territory_id: id };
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

  // Validate pagination
  const pageNum = Number(page);
  const limitNum = Number(limit);
  
  if (pageNum < 1 || limitNum < 1) {
    throw new AppError(httpStatus.BAD_REQUEST, "Page and limit must be positive numbers");
  }

  const skip = (pageNum - 1) * limitNum;

  // Validate sorting
  const validSortFields = ["createdAt", "updatedAt", "estimatedValue", "name"];
  if (!validSortFields.includes(sortBy)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Sort by must be one of: ${validSortFields.join(", ")}`
    );
  }
  
  const sortDirection = sortOrder === "asc" ? 1 : -1;
  const sortObject = { [sortBy]: sortDirection };

  // Fetch leads and total count
  const [leads, total, statusSummary] = await Promise.all([
    Lead.find(filter)
      .populate("owner_id", "name email profileImage")
      .sort(sortObject)
      .skip(skip)
      .limit(limitNum),
    Lead.countDocuments(filter),
    Lead.aggregate([
      { $match: { territory_id: territory._id } },
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ])
  ]);

  // Calculate total potential value
  const potentialValue = await Lead.aggregate([
    { $match: { territory_id: territory._id, status: { $ne: "lost" } } },
    { $group: { _id: null, total: { $sum: "$estimatedValue" } } }
  ]);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Territory leads fetched successfully",
    data: leads,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
      territoryInfo: {
        name: territory.name,
        region: territory.region,
        status: territory.status
      },
      summary: {
        statusBreakdown: statusSummary,
        totalPotentialValue: potentialValue[0]?.total || 0
      }
    }
  });
});


//OPTIONAL

// Get territory performance metrics
export const getTerritoryPerformance = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Check if territory exists
  const territory = await Territory.findById(id)
    .populate("assigned_partner_id", "name email businessName");

  if (!territory) {
    throw new AppError(httpStatus.NOT_FOUND, "Territory not found");
  }

  // Get performance metrics
  const [leadConversion, monthlyLeads, topPerformingLeads] = await Promise.all([
    Lead.aggregate([
      { $match: { territory_id: territory._id } },
      {
        $group: {
          _id: null,
          totalLeads: { $sum: 1 },
          convertedLeads: {
            $sum: {
              $cond: [{ $eq: ["$status", "won"] }, 1, 0]
            }
          }
        }
      }
    ]),
    Lead.aggregate([
      {
        $match: {
          territory_id: territory._id,
          createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) }
        }
      },
      { $group: { _id: null, count: { $sum: 1 } } }
    ]),
    Lead.find({ territory_id: territory._id, status: "won" })
      .sort({ estimatedValue: -1 })
      .limit(5)
      .populate("owner_id", "name email")
  ]);

  const conversionRate = leadConversion[0]?.totalLeads > 0
    ? ((leadConversion[0].convertedLeads / leadConversion[0].totalLeads) * 100).toFixed(1)
    : 0;

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Territory performance fetched",
    data: {
      territory: {
        id: territory._id,
        name: territory.name,
        region: territory.region,
        assignedPartner: territory.assigned_partner_id
      },
      metrics: {
        totalLeads: leadConversion[0]?.totalLeads || 0,
        convertedLeads: leadConversion[0]?.convertedLeads || 0,
        conversionRate: Number(conversionRate),
        monthlyLeads: monthlyLeads[0]?.count || 0
      },
      topPerformingLeads
    }
  });
});

// Unassign partner from territory
export const unassignPartner = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Find territory
  const territory = await Territory.findById(id);
  if (!territory) {
    throw new AppError(httpStatus.NOT_FOUND, "Territory not found");
  }

  if (!territory.assigned_partner_id) {
    throw new AppError(httpStatus.BAD_REQUEST, "No partner assigned to this territory");
  }

  // Update territory
  territory.assigned_partner_id = null;
  territory.status = "unassigned";
  await territory.save();

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partner unassigned from territory successfully",
    data: {
      territoryId: territory._id,
      name: territory.name,
      status: territory.status
    }
  });
});

// Bulk assign territories to partner
export const bulkAssignTerritories = catchAsync(async (req, res) => {
  const { territoryIds, partnerId } = req.body;

  // Validate input
  if (!Array.isArray(territoryIds) || territoryIds.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "territoryIds array is required");
  }

  if (!partnerId || !mongoose.Types.ObjectId.isValid(partnerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid partner ID is required");
  }

  // Validate all territory IDs
  const validTerritories = [];
  const invalidTerritories = [];

  for (const tid of territoryIds) {
    if (mongoose.Types.ObjectId.isValid(tid)) {
      validTerritories.push(tid);
    } else {
      invalidTerritories.push(tid);
    }
  }

  if (validTerritories.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "No valid territory IDs provided");
  }

  // Update all territories
  const result = await Territory.updateMany(
    { _id: { $in: validTerritories } },
    { 
      assigned_partner_id: partnerId,
      status: "active",
      updatedAt: new Date()
    }
  );

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `${result.modifiedCount} territories assigned to partner`,
    data: {
      assignedCount: result.modifiedCount,
      totalRequested: territoryIds.length,
      invalidTerritories: invalidTerritories.length
    }
  });
});