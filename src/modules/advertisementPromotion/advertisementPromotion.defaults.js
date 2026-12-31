import {
  ADVERTISEMENT_CATEGORIES,
} from "../advertisementSubscription/advertisementSubscription.constants.js";

export const ADVERTISEMENT_BUNDLE_CODES = [
  "STARTER_PROMOTION",
  "BUSINESS_PROMOTION",
  "PREMIUM_PROMOTION",
];

export const ADVERTISEMENT_BUNDLE_STATUSES = ["ACTIVE", "INACTIVE"];

export const DEFAULT_ADVERTISEMENT_BUNDLES = [
  {
    code: "STARTER_PROMOTION",
    name: "Starter Promotion",
    description: "Home Page Banner + Listing Page Banner",
    baseDurationDays: 30,
    bundlePrice: 8.9,
    status: "ACTIVE",
    displayOrder: 1,
    items: [
      { category: "HOME_PAGE_BANNER", quantity: 1 },
      { category: "LISTING_BANNER", quantity: 1 },
    ],
  },
  {
    code: "BUSINESS_PROMOTION",
    name: "Business Promotion",
    description: "Home Page Banner + Listing Page Banner + 1 Small Ad Space",
    baseDurationDays: 30,
    bundlePrice: 10.9,
    status: "ACTIVE",
    displayOrder: 2,
    items: [
      { category: "HOME_PAGE_BANNER", quantity: 1 },
      { category: "LISTING_BANNER", quantity: 1 },
      { category: "SMALL_ADVERTISEMENT_SPACE", quantity: 1 },
    ],
  },
  {
    code: "PREMIUM_PROMOTION",
    name: "Premium Promotion",
    description:
      "Home Page Banner + Listing Page Banner + 2 Small Ad Spaces",
    baseDurationDays: 30,
    bundlePrice: 12.9,
    status: "ACTIVE",
    displayOrder: 3,
    isBestValue: true,
    items: [
      { category: "HOME_PAGE_BANNER", quantity: 1 },
      { category: "LISTING_BANNER", quantity: 1 },
      { category: "SMALL_ADVERTISEMENT_SPACE", quantity: 2 },
    ],
  },
];

export const DEFAULT_ADVERTISEMENT_LAUNCH_OFFER = {
  enabled: true,
  title: "Book any 30-Day Advertisement and Get 15 Days FREE",
  description: "30 Days + 15 Days FREE",
  triggerDurationDays: 30,
  freeAdditionalDays: 15,
  validFrom: null,
  validUntil: null,
};

export const isValidAdvertisementBundleItemCategory = (category) =>
  ADVERTISEMENT_CATEGORIES.includes(category);
