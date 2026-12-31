import CareerPosition from "./career.model.js";
import CareerApplication from "./careerApplication.model.js";
import { getNextSequence } from "../../shared/counter/counter.service.js";
import { translateDocuments } from "../translation/translation.service.js";

export const createPosition = async (data) => {
  return CareerPosition.create(data);
};

export const getOpenPositions = async (page, limit) => {
  const skip = (page - 1) * limit;

  const [result = {}] = await CareerPosition.aggregate([
    { $match: { isDeleted: false } },
    {
      $facet: {
        data: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              title: 1,
              description: 1,
              createdAt: 1,
              updatedAt: 1,
            },
          },
        ],
        metadata: [{ $count: "total" }],
      },
    },
  ]);
  const positions = result.data || [];
  const total = result.metadata?.[0]?.total || 0;

  return {
    data: positions,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// Public, unpaginated, mapped to { id, title, description } for the user-facing career page
export const getPublicOpenPositions = async (language = "en") => {
  const positions = await CareerPosition.aggregate([
    { $match: { isDeleted: false } },
    { $sort: { createdAt: -1 } },
    {
      $project: {
        title: 1,
        description: 1,
        translations: 1,
      },
    },
  ]);

  await translateDocuments({
    documents: positions,
    model: CareerPosition,
    language,
    paths: ["title", "description"],
  });

  return positions.map((p) => ({
    id: p._id,
    title: p.title,
    description: p.description,
  }));
};

export const getDeletedPositions = async () => {
  return CareerPosition.find({ isDeleted: true }).sort({ updatedAt: -1 });
};

export const softDeletePosition = async (id) => {
  return CareerPosition.findByIdAndUpdate(id, { isDeleted: true }, { returnDocument: "after" });
};

export const getStats = async () => {
  const [totalApplications, openPositions, deletedPositions, deletedApplications] =
    await Promise.all([
      CareerApplication.countDocuments({ isDeleted: false }),
      CareerPosition.countDocuments({ isDeleted: false }),
      CareerPosition.countDocuments({ isDeleted: true }),
      CareerApplication.countDocuments({ isDeleted: true }),
    ]);

  return {
    totalApplications,
    openPositions,
    deleted: deletedPositions + deletedApplications,
  };
};

export const getApplications = async (page, limit) => {
  const skip = (page - 1) * limit;

  const [result = {}] = await CareerApplication.aggregate([
    { $match: { isDeleted: false } },
    {
      $facet: {
        data: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              applicationId: 1,
              name: 1,
              email: 1,
              mobile: 1,
              governmentId: 1,
              positionTitle: 1,
              message: 1,
              createdAt: 1,
            },
          },
        ],
        metadata: [{ $count: "total" }],
      },
    },
  ]);
  const applications = result.data || [];
  const total = result.metadata?.[0]?.total || 0;

  return {
    data: applications,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// Public: create an application from the "Join Our Team" form
export const createApplication = async ({ fullName, email, phone, governmentId, jobRole, message }) => {
  // Best-effort match against a real open position by title; falls back to freeform text
  const matchedPosition = await CareerPosition.findOne({
    isDeleted: false,
    title: { $regex: `^${jobRole}$`, $options: "i" },
  });

  const sequence = await getNextSequence("CAREER_APPLICATION");
  const applicationId = `CMP-${String(sequence).padStart(3, "0")}`;

  return CareerApplication.create({
    applicationId,
    position: matchedPosition ? matchedPosition._id : undefined,
    positionTitle: jobRole,
    name: fullName,
    email,
    mobile: phone,
    governmentId,
    message,
  });
};

export const getDeletedApplications = async () => {
  return CareerApplication.find({ isDeleted: true }).sort({ updatedAt: -1 });
};

export const softDeleteApplication = async (id) => {
  return CareerApplication.findByIdAndUpdate(id, { isDeleted: true }, { returnDocument: "after" });
};

export const updatePosition = async (id, data) => {
  return CareerPosition.findByIdAndUpdate(id, data, {
    returnDocument: "after",
    runValidators: true,
  });
};

export const getDeletedItems = async (page, limit) => {
  const skip = (page - 1) * limit;

  const [positionResult = {}, applicationResult = {}] = await Promise.all([
    CareerPosition.aggregate([
      { $match: { isDeleted: true } },
      {
        $facet: {
          items: [
            { $sort: { updatedAt: -1 } },
            { $skip: skip },
            { $limit: limit },
            { $project: { title: 1, description: 1, updatedAt: 1 } },
          ],
          metadata: [{ $count: "total" }],
        },
      },
    ]),
    CareerApplication.aggregate([
      { $match: { isDeleted: true } },
      {
        $facet: {
          items: [
            { $sort: { updatedAt: -1 } },
            { $skip: skip },
            { $limit: limit },
            {
              $project: {
                name: 1,
                email: 1,
                positionTitle: 1,
                updatedAt: 1,
              },
            },
          ],
          metadata: [{ $count: "total" }],
        },
      },
    ]),
  ]);
  const positionPage = positionResult[0] || {};
  const applicationPage = applicationResult[0] || {};
  const positions = positionPage.items || [];
  const applications = applicationPage.items || [];
  const positionTotal = positionPage.metadata?.[0]?.total || 0;
  const applicationTotal = applicationPage.metadata?.[0]?.total || 0;

  return {
    positions,
    applications,

    pagination: {
      page,
      limit,

      positionTotal,
      positionPages: Math.ceil(positionTotal / limit),

      applicationTotal,
      applicationPages: Math.ceil(applicationTotal / limit),
    },
  };
};
