import ContactUs from "./contactUs.model.js";
import ApiError from "../../utils/ApiError.js";

const escapeRegex = (value = "") => {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const generateInquiryId = async () => {
  const lastEntry = await ContactUs.findOne({ inquiryId: { $exists: true } })
    .sort({ createdAt: -1 })
    .select("inquiryId");

  let nextNumber = 1;

  if (lastEntry?.inquiryId) {
    const lastNumber = Number(lastEntry.inquiryId.replace("CMP-", ""));
    if (!Number.isNaN(lastNumber)) {
      nextNumber = lastNumber + 1;
    }
  }

  return `CMP-${String(nextNumber).padStart(3, "0")}`;
};

/*
|--------------------------------------------------------------------------
| Public — user submits the contact form
|--------------------------------------------------------------------------
*/
export const createContactUsService = async (payload) => {
  const inquiryId = await generateInquiryId();

  const entry = await ContactUs.create({
    inquiryId,
    fullName: payload.fullName,
    email: payload.email,
    phone: payload.phone || "",
    subject: payload.subject,
    message: payload.message,
  });

  return entry;
};

/*
|--------------------------------------------------------------------------
| Admin — overview stats
|--------------------------------------------------------------------------
*/
export const getContactUsOverviewService = async () => {
  const [totalInquiries, unreadCount, deletedCount] = await Promise.all([
    ContactUs.countDocuments({ status: "ACTIVE" }),
    ContactUs.countDocuments({ status: "ACTIVE", isRead: false }),
    ContactUs.countDocuments({ status: "DELETED" }),
  ]);

  return { totalInquiries, unreadCount, deletedCount };
};

/*
|--------------------------------------------------------------------------
| Admin — list all inquiries
|--------------------------------------------------------------------------
*/
export const getAllContactUsService = async (query) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;
  const skip = (page - 1) * limit;

  const filter = { status: "ACTIVE" };

  if (query.date) {
    const startOfDay = new Date(query.date);
    const endOfDay = new Date(query.date);
    endOfDay.setHours(23, 59, 59, 999);
    filter.createdAt = { $gte: startOfDay, $lte: endOfDay };
  }

  if (query.search) {
    const searchRegex = { $regex: escapeRegex(query.search), $options: "i" };
    filter.$or = [
      { fullName: searchRegex },
      { email: searchRegex },
      { phone: searchRegex },
      { inquiryId: searchRegex },
    ];
  }

  const [result = {}] = await ContactUs.aggregate([
    { $match: filter },
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              inquiryId: 1,
              fullName: 1,
              email: 1,
              phone: 1,
              isRead: 1,
              status: 1,
              createdAt: 1,
            },
          },
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);
  const items = result.items || [];
  const totalItems = result.metadata?.[0]?.totalItems || 0;

  return {
    items,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  };
};

/*
|--------------------------------------------------------------------------
| Admin — get single inquiry (marks as read)
|--------------------------------------------------------------------------
*/
export const getContactUsByIdService = async (id) => {
  const entry = await ContactUs.findOne({ _id: id, status: "ACTIVE" });

  if (!entry) {
    throw ApiError(404, "Enquiry not found");
  }

  if (!entry.isRead) {
    entry.isRead = true;
    await entry.save();
  }

  return entry;
};

/*
|--------------------------------------------------------------------------
| Admin — soft-delete an inquiry
|--------------------------------------------------------------------------
*/
export const deleteContactUsService = async (id, adminId) => {
  const entry = await ContactUs.findOne({ _id: id, status: "ACTIVE" });

  if (!entry) {
    throw ApiError(404, "Enquiry not found");
  }

  entry.status = "DELETED";
  entry.deletedAt = new Date();
  entry.deletedBy = adminId;

  await entry.save();

  return entry;
};
