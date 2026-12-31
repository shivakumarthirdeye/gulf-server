import ApiError from "../../utils/ApiError.js";
import { ADVERTISEMENT_BUSINESS_CATEGORIES } from "../advertisement/advertisementBusiness.constants.js";
import DealerProfileMaster from "./models/dealerProfileMaster.model.js";

const defaultDealerProfileMasters = [
  {
    key: "businessCategory",
    label: "Business Category",
    isRequired: true,
    options: ADVERTISEMENT_BUSINESS_CATEGORIES,
  },
  {
    key: "businessType",
    label: "Business Type",
    isRequired: false,
    options: [
      "Individual Dealer",
      "Multi-Brand Dealer",
      "Authorized Dealer",
    ],
  },
];

export const createMasterOptionValue = (value = "") => String(value).trim();

const normalizeOptions = (options = []) => {
  const byValue = new Set();

  return options
    .map((option) => {
      const label = String(option.label || "").trim();
      const value = String(option.value || label).trim();
      const normalizedValue = createMasterOptionValue(value || label);

      if (!label || !normalizedValue) {
        return null;
      }

      if (byValue.has(normalizedValue)) {
        throw ApiError(400, `Duplicate option "${label}"`);
      }

      byValue.add(normalizedValue);

      return {
        value: normalizedValue,
        label,
        isActive: option.isActive !== false,
      };
    })
    .filter(Boolean);
};

const getPublicOptionPayload = (master) =>
  (master?.options || [])
    .filter((option) => option.isActive)
    .map((option) => ({
      value: option.value,
      label: option.label,
    }));

const buildDefaultMasterPayload = (master) => ({
  ...master,
  isActive: true,
  options: normalizeOptions(
    master.options.map((option) => ({
      label: option.label || option,
      value: option.code || option.value || option.label || option,
      isActive: true,
    })),
  ),
});

const ensureDefaultDealerProfileMasters = async () => {
  await Promise.all(
    defaultDealerProfileMasters.map((master) =>
      DealerProfileMaster.updateOne(
        { key: master.key },
        { $setOnInsert: buildDefaultMasterPayload(master) },
        { upsert: true },
      ),
    ),
  );
};

export const getDealerProfileMastersService = async (query = {}) => {
  await ensureDefaultDealerProfileMasters();

  const filter = {};

  if (query.key) {
    filter.key = query.key;
  }

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }

  const items = await DealerProfileMaster.find(filter)
    .sort({ key: 1 })
    .lean();

  return {
    items,
    pagination: {
      page: 1,
      limit: items.length,
      totalItems: items.length,
      totalPages: items.length ? 1 : 0,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  };
};

export const getDealerProfileMasterOptionsService = async ({
  key,
  isActive = true,
} = {}) => {
  await ensureDefaultDealerProfileMasters();

  const master = await DealerProfileMaster.findOne({
    key,
    ...(isActive ? { isActive: true } : {}),
  }).lean();

  if (!master) {
    return [];
  }

  return getPublicOptionPayload(master);
};

export const updateDealerProfileMasterService = async (key, payload) => {
  await ensureDefaultDealerProfileMasters();

  const master = await DealerProfileMaster.findOne({ key });

  if (!master) {
    throw ApiError(404, "Dealer profile master not found");
  }

  if (payload.isRequired !== undefined) {
    master.isRequired = Boolean(payload.isRequired);
  }

  if (payload.isActive !== undefined) {
    master.isActive = Boolean(payload.isActive);
  }

  if (payload.options !== undefined) {
    master.options = normalizeOptions(payload.options);
  }

  await master.save();

  return master.toObject();
};
