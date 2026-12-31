import ApiError from "../../utils/ApiError.js";
import mongoose from "mongoose";
import Advertisement from "../advertisement/advertisement.model.js";
import { ADVERTISEMENT_CATEGORY_LABELS } from "../advertisementSubscription/advertisementSubscription.constants.js";
import Dealer from "../dealer/dealer.model.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import User from "../user/user.model.js";
import UserSubscription from "../userSubscription/userSubscription.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import { PAYMENT_PURPOSES, PAYMENT_STATUSES } from "./payment.constants.js";
import { PaymentIntent } from "./payment.model.js";

const invoiceNumber = (payment) =>
  `INV-${String(payment.publicId || payment._id).slice(-8).toUpperCase()}`;

const money = (value) => Number(Number(value || 0).toFixed(3));

// Persist the tax breakdown alongside the amount being charged, never reconstruct
// historical tax from a plan that an administrator may have edited since purchase.
export const buildInvoicePricingSnapshot = (prices, total) => {
  if (!prices.length || money(prices.reduce((sum, price) => sum + price.finalPrice, 0)) !== money(total)) return null;
  const rates = [...new Set(prices.filter((price) => price.vatAmount > 0).map((price) => price.vatPercentage))];
  return {
    vatAmount: money(prices.reduce((sum, price) => sum + price.vatAmount, 0)),
    addOnVatAmount: money(prices.slice(1).reduce((sum, price) => sum + price.vatAmount, 0)),
    vatRate: rates.length > 1 ? null : (rates[0] || 0),
  };
};

const getListingTitle = (listing) => {
  const info = listing?.vehicleInfo || {};
  return (
    info.title ||
    [
      info.manufacturingYear,
      info.brand?.name || info.brand,
      info.catalogModel?.name || info.catalogModel,
      info.variantTrim,
    ]
      .filter(Boolean)
      .join(" ") ||
    "Vehicle listing"
  );
};

export const baseInvoice = ({ payment, user, title, billedTo, lineItems, meta = {} }) => {
  const total = money(payment.amount ?? lineItems.reduce((sum, item) => sum + money(item.amount), 0));
  const pricing = payment.metadata?.invoicePricing || meta.invoicePricing;
  const taxKnown = pricing ? true : (meta.taxKnown ?? (meta.vatAmount != null));
  const vatAmount = taxKnown ? money(pricing?.vatAmount ?? meta.vatAmount) : 0;
  const addons = money(Number(payment.metadata?.addOnAmount || 0) - Number(pricing?.addOnVatAmount || 0));
  const discount = money(meta.discount);
  const subtotal = money(total - vatAmount - addons + discount);
  const walletAmount = money(payment.walletAmount);
  const onlineAmount = money(payment.onlineAmount ?? Math.max(0, total - walletAmount));
  const items = lineItems.map((item, index) => ({
    ...item,
    quantity: 1,
    amount: index === 0 ? subtotal : money(item.amount),
  }));
  if (addons > 0) items.push({ description: "Purchased add-ons", reference: "", quantity: 1, amount: addons });

  return {
    invoiceNumber: invoiceNumber(payment),
    paymentId: payment.publicId,
    purpose: payment.purpose,
    title,
    status: payment.status,
    currency: payment.currency || "BHD",
    issuedAt: payment.paidAt || payment.createdAt,
    paidAt: payment.paidAt || null,
    paymentMethod:
      Number(payment.amount || 0) <= 0
        ? "Free"
        : payment.provider === "INTERNAL_WALLET"
          ? "Wallet"
          : walletAmount && onlineAmount
            ? "Mixed"
            : payment.provider === "ADMIN"
              ? "Manual"
              : "Card",
    billedTo: {
      name: billedTo?.name || user?.fullName || user?.name || "Customer",
      email: billedTo?.email || user?.email || "",
      phone: billedTo?.phone || user?.phone || "",
      country: billedTo?.country || user?.countryIso || "",
      companyName: billedTo?.name || user?.dealerProfile?.businessName || "",
    },
    lineItems: items,
    subtotal: money(subtotal),
    walletAmount,
    onlineAmount,
    addons,
    discount,
    vatAmount,
    taxKnown,
    vatRate: vatAmount > 0 ? (pricing ? pricing.vatRate : meta.vatRate) : 0,
    total,
    meta,
  };
};

const buildAdvertisementInvoice = async ({ payment, user }) => {
  const advertisement = await Advertisement.findById(payment.targetId).lean();

  const invoice = baseInvoice({
    payment,
    user,
    title: "Advertisement Invoice",
    lineItems: [
      {
        description:
          advertisement?.name || advertisement?.title ||
          advertisement?.details?.title ||
          "Advertisement Plan",
        reference: advertisement?.advertisementId || String(advertisement?._id || ""),
        amount: payment.amount,
      },
    ],
    meta: {
      category: advertisement?.category || "",
      taxName: advertisement?.taxName || "VAT",
      vatAmount: money(advertisement?.vatAmount),
      vatRate: Number(advertisement?.vatRate || 0) * 100,
      packageName: advertisement?.bundleNameSnapshot || advertisement?.name || "Advertisement Plan",
      listingId: advertisement?.advertisementId || "",
      itemName: advertisement?.details?.businessName || "",
      duration: advertisement?.durationDays ? `${advertisement.durationDays} days` : "",
      discount: money(advertisement?.savingsSnapshot),
      validFrom: advertisement?.startsAt,
      validUntil: advertisement?.endsAt,
    },
  });

  if (advertisement?.packageType === "BUNDLE" && advertisement.bundleItemsSnapshot?.length) {
    // Use the purchased bundle snapshot, never today's editable plan prices.
    invoice.lineItems = advertisement.bundleItemsSnapshot.map((item) => ({
      description: item.categoryLabel || ADVERTISEMENT_CATEGORY_LABELS[item.category] || item.category,
      reference: invoice.meta.listingId,
      quantity: item.quantity,
      amount: money(item.lineTotal),
    }));
    invoice.meta.bundleQuantity = invoice.lineItems.reduce((sum, item) => sum + item.quantity, 0);
  }

  return invoice;
};

const buildListingPlanInvoice = async ({ payment, user }) => {
  const purchase = await ListingPlanPurchase.findById(payment.targetId).lean();
  const listing = purchase?.listing
    ? await VehicleListing.findById(purchase.listing)
        .select("listingId addOns publishedAt expiresAt vehicleInfo.title vehicleInfo.manufacturingYear vehicleInfo.brand vehicleInfo.catalogModel vehicleInfo.variantTrim")
        .populate("vehicleInfo.brand", "name")
        .populate("vehicleInfo.catalogModel", "name")
        .lean()
    : null;

  const addOns = listing?.addOns || [];
  const pricing = purchase && addOns.every((addOn) => addOn.basePriceSnapshot != null)
    ? buildInvoicePricingSnapshot([
        { finalPrice: purchase.finalPrice, vatAmount: purchase.vatAmount, vatPercentage: purchase.vatPercentage },
        ...addOns.map((addOn) => ({ finalPrice: addOn.priceSnapshot, vatAmount: addOn.vatAmountSnapshot || 0, vatPercentage: addOn.vatPercentageSnapshot || 0 })),
      ], payment.amount)
    : null;

  return baseInvoice({
    payment,
    user,
    title: "Listing Plan Invoice",
    lineItems: [
      {
        description: purchase?.planNameSnapshot || "Listing Plan",
        reference: getListingTitle(listing),
        amount: payment.amount,
      },
    ],
    meta: {
      taxName: purchase?.taxName || "VAT",
      invoicePricing: pricing,
      taxKnown: Number(payment.metadata?.addOnAmount || 0) === 0,
      vatAmount: money(purchase?.vatAmount),
      vatRate: purchase?.vatPercentage || 0,
      category: purchase?.category,
      packageName: purchase?.planNameSnapshot,
      listingId: listing?.listingId || purchase?.listing || "",
      itemName: getListingTitle(listing),
      duration: purchase?.listingDurationSnapshot,
      validFrom: listing?.publishedAt || purchase?.purchasedAt,
      validUntil: listing?.expiresAt,
    },
  });
};

const buildUserSubscriptionInvoice = async ({ payment, user }) => {
  const subscription = await UserSubscription.findById(payment.targetId).lean();

  return baseInvoice({
    payment,
    user,
    title: "Subscription Invoice",
    lineItems: [
      {
        description: subscription?.planNameSnapshot || "Subscription Plan",
        reference: subscription?.category || "",
        amount: payment.amount,
      },
    ],
    meta: {
      category: subscription?.category,
      packageName: subscription?.planNameSnapshot,
      duration: subscription?.listingDurationSnapshot,
      validFrom: subscription?.activatedAt || subscription?.purchasedAt,
      validUntil: subscription?.expiresAt,
    },
  });
};

const buildDealerSubscriptionInvoice = async ({ payment, user }) => {
  const subscription = await DealerSubscription.findById(payment.targetId).lean();
  const dealer = subscription?.dealer
    ? await Dealer.findById(subscription.dealer).select("business user").lean()
    : null;

  return baseInvoice({
    payment,
    user,
    title: "Dealer Subscription Invoice",
    billedTo: {
      name: dealer?.business?.name,
      email: dealer?.business?.email,
      phone: dealer?.business?.phone,
    },
    lineItems: [
      {
        description: subscription?.planNameSnapshot || "Business Showcase Plan",
        reference: subscription?.subId || "",
        amount: payment.amount,
      },
    ],
    meta: {
      validFrom: subscription?.startDate,
      validUntil: subscription?.endDate,
      isRenewal: Boolean(subscription?.isRenewal),
      category: "Dealer subscription",
      packageName: subscription?.planNameSnapshot,
      itemName: dealer?.business?.name,
      duration: subscription?.durationDaysSnapshot ? `${subscription.durationDaysSnapshot} days` : "",
    },
  });
};

export const getPaymentInvoiceService = async ({
  paymentId,
  userId = null,
  allowAdmin = false,
}) => {
  const query = {
    publicId: String(paymentId || "").toUpperCase().trim(),
  };

  if (!allowAdmin) {
    query.user = userId;
  }

  const payment = await PaymentIntent.findOne(query).lean();

  if (!payment) {
    throw ApiError(404, "Invoice not found");
  }

  if (payment.status !== PAYMENT_STATUSES.CAPTURED) {
    throw ApiError(409, "Invoice is available only after successful payment");
  }

  const user = await User.findById(payment.user).select("fullName name email phone countryIso dealerProfile.businessName").lean();
  const args = { payment, user };

  if (payment.purpose === PAYMENT_PURPOSES.ADVERTISEMENT) {
    return buildAdvertisementInvoice(args);
  }

  if (payment.purpose === PAYMENT_PURPOSES.LISTING_PLAN_PURCHASE) {
    return buildListingPlanInvoice(args);
  }

  if (payment.purpose === PAYMENT_PURPOSES.USER_SUBSCRIPTION) {
    return buildUserSubscriptionInvoice(args);
  }

  if (payment.purpose === PAYMENT_PURPOSES.DEALER_SUBSCRIPTION) {
    return buildDealerSubscriptionInvoice(args);
  }

  return baseInvoice({
    payment,
    user,
    title: "Payment Invoice",
    lineItems: [
      {
        description: "GulfInCart payment",
        reference: payment.publicId,
        amount: payment.amount,
      },
    ],
  });
};

export const getDealerBillingInvoiceService = async ({ subscriptionId, userId }) => {
  if (!mongoose.isValidObjectId(subscriptionId)) throw ApiError(404, "Invoice not found");
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } }).lean();
  const subscription = dealer && await DealerSubscription.findOne({ _id: subscriptionId, dealer: dealer._id }).lean();
  if (!subscription) throw ApiError(404, "Invoice not found");
  if (subscription.paymentIntent) {
    const payment = await PaymentIntent.findById(subscription.paymentIntent).select("publicId").lean();
    if (!payment) throw ApiError(404, "Payment record not found");
    return getPaymentInvoiceService({ paymentId: payment.publicId, userId });
  }
  if (!["ACTIVE", "EXPIRED"].includes(subscription.status) || subscription.paymentMethod === "ADMIN_GRANT") {
    throw ApiError(409, "No successful payment invoice is available for this subscription");
  }
  const user = await User.findById(userId).select("fullName email phone countryIso").lean();
  const walletAmount = money(subscription.walletAmountUsed);
  return baseInvoice({
    payment: {
      _id: subscription._id, publicId: subscription.paymentReference || subscription.subId,
      purpose: PAYMENT_PURPOSES.DEALER_SUBSCRIPTION, status: PAYMENT_STATUSES.CAPTURED,
      amount: subscription.amount, currency: subscription.currency, walletAmount,
      onlineAmount: subscription.onlineAmountPaid || (["MANUAL", "OFFLINE"].includes(subscription.paymentMethod) ? 0 : Math.max(0, subscription.amount - walletAmount)),
      provider: subscription.paymentMethod === "WALLET" ? "INTERNAL_WALLET" : ["MANUAL", "OFFLINE"].includes(subscription.paymentMethod) ? "ADMIN" : "TAP",
      paidAt: subscription.activatedAt || subscription.createdAt,
    }, user, title: "Dealer Subscription Invoice", billedTo: dealer.business,
    lineItems: [{ description: subscription.planNameSnapshot, reference: subscription.subId, amount: subscription.amount }],
    meta: { packageName: subscription.planNameSnapshot, itemName: dealer.business?.name,
      validFrom: subscription.startDate, validUntil: subscription.endDate,
      duration: subscription.durationDaysSnapshot ? `${subscription.durationDaysSnapshot} days` : "" },
  });
};

export const getAdvertisementDownloadInvoiceService = async ({ advertisementId, userId }) => {
  if (!mongoose.isValidObjectId(advertisementId)) throw ApiError(404, "Invoice not found");
  const ad = await Advertisement.findOne({ _id: advertisementId, createdByUser: userId, isDeleted: false }).lean();
  if (!ad) throw ApiError(404, "Invoice not found");
  if (ad.paymentIntent) {
    const payment = await PaymentIntent.findById(ad.paymentIntent).select("publicId").lean();
    if (!payment) throw ApiError(404, "Payment record not found");
    return getPaymentInvoiceService({ paymentId: payment.publicId, userId });
  }
  if (ad.dealerSubscription) return getDealerBillingInvoiceService({ subscriptionId: ad.dealerSubscription, userId });
  throw ApiError(409, "No payment invoice is available for this advertisement");
};
