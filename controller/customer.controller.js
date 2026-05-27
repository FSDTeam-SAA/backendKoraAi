import mongoose from "mongoose";
import httpStatus from "http-status";
import Customer from "../model/customer.model.js";
import User from "../model/user.model.js";
import Appointment from "../model/appointment.model.js";
import Accounting from "../model/accounting.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { generateOTP } from "../utils/commonMethod.js";
import { sendEmail } from "../utils/sendEmail.js";

export const createCustomer = catchAsync(async (req, res) => {
  const { name, email, phone, password, notes, tags } = req.body;
  const userId = req.user._id;
  const userRole = req.user.role;

  if (!name || !email || !phone) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: name, email, and phone must be provided"
    );
  }

  const trimmedName = name.trim();
  const trimmedEmail = email.toLowerCase().trim();
  const trimmedPhone = phone.trim();
  const trimmedNotes = notes?.trim();

  let owner_id = userRole === "business_owner" ? userId : null;
  const partner_id = userRole === "sale_partner" ? userId : (req.body.partner_id || null);

  // When a sale_partner creates a customer, also register them as a business_owner
  if (userRole === "sale_partner") {
    if (!password || String(password).trim().length < 6) {
      throw new AppError(httpStatus.BAD_REQUEST, "Password is required and must be at least 6 characters");
    }

    const existingUser = await User.findOne({ email: trimmedEmail });

    if (existingUser) {
      if (existingUser.role !== "business_owner") {
        throw new AppError(httpStatus.CONFLICT, "A user with this email already exists with a different role");
      }
      owner_id = existingUser._id;
    } else {
      const businessOwner = await User.create({
        name: trimmedName,
        email: trimmedEmail,
        password: String(password).trim(),
        phoneNumber: trimmedPhone,
        role: "business_owner",
        addedBy: userId,
        verificationInfo: { verified: true },
      });
      owner_id = businessOwner._id;

      await sendEmail(
        trimmedEmail,
        "Welcome to KoraAI — Your Account Details",
        `<p>Hi ${trimmedName},</p>
         <p>Your KoraAI business owner account has been created by your sales partner.</p>
         <p><strong>Email:</strong> ${trimmedEmail}<br/>
         <strong>Password:</strong> ${String(password).trim()}</p>
         <p>Please log in and change your password after first login.</p>`
      );
    }
  }

  if (!owner_id) {
    throw new AppError(httpStatus.BAD_REQUEST, "owner_id is required");
  }

  const existingCustomer = await Customer.findOne({ email: trimmedEmail });
  if (existingCustomer) {
    throw new AppError(httpStatus.CONFLICT, "Customer with this email already exists");
  }

  const customer = await Customer.create({
    name: trimmedName,
    email: trimmedEmail,
    phone: trimmedPhone,
    notes: trimmedNotes,
    tags: tags || [],
    owner_id,
    partner_id,
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Customer created successfully",
    data: customer,
  });
});


export const getAllCustomers = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, search = "" } = req.query;
  const userId = req.user._id;
  const userRole = req.user.role;

 
  const filter = {};
  

  if (userRole === "business_owner") {
    filter.owner_id = userId;
  }
  if (userRole === "sale_partner") {
    filter.partner_id = userId;
  }
  

  if (status) {
    filter.status = status;
  }
  
  
  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
      { phone: { $regex: search, $options: "i" } }
    ];
  }

  
  const skip = (Number(page) - 1) * Number(limit);


  const [customers, total] = await Promise.all([
    Customer.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Customer.countDocuments(filter)
  ]);

  
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customers fetched successfully",
    data: customers,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit))
    }
  });
});
           
export const getCustomerById = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer ID");
  }

  // Find customer
  const customer = await Customer.findById(id);

  // Check if customer exists
  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customer fetched successfully",
    data: customer
  });
});

export const updateCustomer = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer ID");
  }

  // Trim string fields if present
  if (updateData.name) {
    updateData.name = updateData.name.trim();
  }
  if (updateData.email) {
    updateData.email = updateData.email.toLowerCase().trim();
  }
  if (updateData.phone) {
    updateData.phone = updateData.phone.trim();
  }
  if (updateData.notes) {
    updateData.notes = updateData.notes.trim();
  }

  // Check if email is being updated and already exists
  if (updateData.email) {
    const existingCustomer = await Customer.findOne({
      email: updateData.email,
      _id: { $ne: id }
    });
    if (existingCustomer) {
      throw new AppError(httpStatus.CONFLICT, "Customer with this email already exists");
    }
  }

  // Update customer
  const customer = await Customer.findByIdAndUpdate(
    id,
    updateData,
    { new: true, runValidators: true }
  );

  // Check if customer exists
  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customer updated successfully",
    data: customer
  });
});

export const deleteCustomer = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer ID");
  }

  // Check if customer has appointments
  const appointmentsCount = await Appointment.countDocuments({
    $or: [{ client: id }, { customer: id }],
  });
  if (appointmentsCount > 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Cannot delete customer with ${appointmentsCount} existing appointments. Archive instead.`
    );
  }

  // Find and delete customer
  const customer = await Customer.findByIdAndDelete(id);

  // Check if customer exists
  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customer deleted successfully",
    data: null
  });
});

export const getCustomerHistory = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer ID");
  }

  // Check if customer exists
  const customer = await Customer.findById(id);
  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  // Fetch appointments and invoices in parallel
  const [appointments, invoices] = await Promise.all([
    Appointment.find({
      $or: [{ client: id }, { customer: id }],
    })
      .populate("employee", "name email profileImage")
      .populate("customer", "name email phone")
      .sort({ appointmentDate: -1, startTime: -1 })
      .limit(10),
    Accounting.find({ customer_id: id })
      .sort({ createdAt: -1 })
      .limit(10)
  ]);

  // Prepare response data
  const historyData = {
    customer: {
      id: customer._id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone
    },
    appointments: {
      total: appointments.length,
      items: appointments
    },
    invoices: {
      total: invoices.length,
      items: invoices
    },
    summary: {
      totalAppointments: appointments.length,
      totalInvoices: invoices.length
    }
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customer history fetched successfully",
    data: historyData
  });
});

export const searchCustomers = catchAsync(async (req, res) => {
  const { q = "" } = req.query;
  const userId = req.user._id;
  const userRole = req.user.role;

  // Validate search query
  if (!q || q.trim().length < 2) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Search query must be at least 2 characters long"
    );
  }

  // Build filter object
  const filter = {
    $or: [
      { name: { $regex: q, $options: "i" } },
      { email: { $regex: q, $options: "i" } },
      { phone: { $regex: q, $options: "i" } }
    ]
  };

  // Role-based filtering
  if (userRole === "business_owner") {
    filter.owner_id = userId;
  }
  if (userRole === "sale_partner") {
    filter.partner_id = userId;
  }

  // Search customers
  const customers = await Customer.find(filter)
    .limit(10)
    .sort({ createdAt: -1 });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customer search completed",
    data: customers,
    meta: {
      query: q,
      total: customers.length
    }
  });
});

export const getCustomerStats = catchAsync(async (req, res) => {
  const userId = req.user._id;
  const userRole = req.user.role;

  const baseFilter = {};
  if (userRole === "business_owner") baseFilter.owner_id = userId;
  if (userRole === "sale_partner") baseFilter.partner_id = userId;

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [
    totalCustomers,
    activeCustomers,
    newCustomers,
    revenueAgg,
  ] = await Promise.all([
    Customer.countDocuments(baseFilter),
    Customer.countDocuments({ ...baseFilter, status: "active" }),
    Customer.countDocuments({ ...baseFilter, createdAt: { $gte: thirtyDaysAgo } }),
    Customer.aggregate([
      { $match: baseFilter },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: { $ifNull: ["$totalSpend", 0] } },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const totalRevenue = revenueAgg?.[0]?.totalRevenue || 0;
  const avgRevenuePerCustomer = totalCustomers > 0 ? totalRevenue / totalCustomers : 0;

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customer stats fetched successfully",
    data: {
      totalCustomers,
      activeCustomers,
      newCustomers,
      avgRevenuePerCustomer,
      totalRevenue,
    },
  });
});

export const importCustomers = catchAsync(async (req, res) => {
  const { customers } = req.body;
  const userId = req.user._id;

  // Validate input
  if (!Array.isArray(customers) || customers.length === 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Provide a non-empty customers array for import"
    );
  }

  // Validate maximum import limit
  const MAX_IMPORT_LIMIT = 100;
  if (customers.length > MAX_IMPORT_LIMIT) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Cannot import more than ${MAX_IMPORT_LIMIT} customers at once`
    );
  }

  // Prepare customers for import
  const preparedCustomers = customers.map((customer) => ({
    name: customer.name?.trim(),
    email: customer.email?.toLowerCase().trim(),
    phone: customer.phone?.trim(),
    notes: customer.notes?.trim(),
    tags: customer.tags || [],
    owner_id: userId,
    status: customer.status || "active"
  }));

  // Filter out customers with missing required fields
  const validCustomers = preparedCustomers.filter(
    (c) => c.name && c.email && c.phone
  );

  if (validCustomers.length === 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "No valid customers to import. Each customer must have name, email, and phone."
    );
  }

  // Import customers
  let result;
  try {
    result = await Customer.insertMany(validCustomers, { ordered: false });
  } catch (error) {
    // Handle partial imports
    if (error.insertedDocs) {
      result = error.insertedDocs;
    } else {
      throw new AppError(
        httpStatus.INTERNAL_SERVER_ERROR,
        "Failed to import customers: " + error.message
      );
    }
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: `${result.length} customers imported successfully`,
    data: {
      imported: result.length,
      totalReceived: customers.length,
      skipped: customers.length - validCustomers.length
    },
    meta: {
      importId: new Date().getTime(),
      importedAt: new Date()
    }
  });
});
