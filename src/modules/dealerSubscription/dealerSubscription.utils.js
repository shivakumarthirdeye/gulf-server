const MS_PER_DAY = 1000 * 60 * 60 * 24;
const OFFER_MONTH_DAYS = 30;
const CYCLE_DAYS = 30;

const startOfDay = (date) => {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
};

export const addOfferDays = (date, days = 0) => {
  const next = new Date(date);
  next.setDate(next.getDate() + Number(days || 0));
  return next;
};

export const getOfferDays = (freeMonths = 0) =>
  Number(freeMonths || 0) * OFFER_MONTH_DAYS;

export const addDealerCycleDays = (date, days = CYCLE_DAYS) =>
  addOfferDays(date, days);

const getLaunchOfferLabel = (subscription = {}) =>
  String(subscription?.launchOfferLabelSnapshot || "Launch Offer").trim() ||
  "Launch Offer";

export const getDealerSubscriptionTotalCycles = (subscription = {}) => {
  const paidDurationDays = Number(subscription?.durationDaysSnapshot || CYCLE_DAYS);
  const paidCycles = Math.max(1, Math.ceil(paidDurationDays / CYCLE_DAYS));
  const offerCycles =
    subscription?.launchOfferApplied
      ? Math.max(0, Number(subscription?.launchOfferFreeMonthsSnapshot || 0))
      : 0;

  return Math.max(1, paidCycles + offerCycles);
};

export const buildDealerSubscriptionCycleWindow = ({
  startDate,
  endDate,
  cycleNumber = 1,
}) => {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const currentCycle = Math.max(1, Number(cycleNumber || 1));
  const cycleStartDate = addDealerCycleDays(start, (currentCycle - 1) * CYCLE_DAYS);
  const uncappedCycleEndDate = addDealerCycleDays(cycleStartDate, CYCLE_DAYS);
  const cycleEndDate =
    end && uncappedCycleEndDate > end ? end : uncappedCycleEndDate;

  return { cycleStartDate, cycleEndDate };
};

export const initializeDealerSubscriptionCycle = (subscription) => {
  if (!subscription?.startDate || !subscription?.endDate) {
    return subscription;
  }

  const totalCycles = getDealerSubscriptionTotalCycles(subscription);
  const cycleNumber = Math.min(
    Math.max(1, Number(subscription.cycleNumber || 1)),
    totalCycles,
  );
  const { cycleStartDate, cycleEndDate } = buildDealerSubscriptionCycleWindow({
    startDate: subscription.startDate,
    endDate: subscription.endDate,
    cycleNumber,
  });

  subscription.totalCycles = totalCycles;
  subscription.cycleNumber = cycleNumber;
  subscription.cycleStartDate = cycleStartDate;
  subscription.cycleEndDate = cycleEndDate;

  return subscription;
};

export const getDealerSubscriptionCycleEndDate = (subscription) => {
  if (subscription?.cycleEndDate) {
    return new Date(subscription.cycleEndDate);
  }

  if (!subscription?.startDate || !subscription?.endDate) {
    return subscription?.endDate ? new Date(subscription.endDate) : null;
  }

  const { cycleEndDate } = buildDealerSubscriptionCycleWindow({
    startDate: subscription.startDate,
    endDate: subscription.endDate,
    cycleNumber: subscription.cycleNumber || 1,
  });

  return cycleEndDate;
};

export const buildDealerSubscriptionDisplayMeta = (subscription, now = new Date()) => {
  const paidDurationDays = Number(subscription?.durationDaysSnapshot || 0);
  const launchOfferFreeMonths = Number(subscription?.launchOfferFreeMonthsSnapshot || 0);
  const launchOfferLabel = getLaunchOfferLabel(subscription);
  const offerDays =
    subscription?.launchOfferApplied && launchOfferFreeMonths > 0
      ? getOfferDays(launchOfferFreeMonths)
      : 0;

  const startDate = subscription?.startDate ? new Date(subscription.startDate) : null;
  const endDate = subscription?.endDate ? new Date(subscription.endDate) : null;
  const cycleStartDate = subscription?.cycleStartDate
    ? new Date(subscription.cycleStartDate)
    : null;
  const cycleEndDate = subscription?.cycleEndDate
    ? new Date(subscription.cycleEndDate)
    : null;
  const fallbackTotalDays =
    startDate && endDate ? Math.max(1, Math.round((endDate - startDate) / MS_PER_DAY)) : 0;
  const daysTotal = Math.max(0, paidDurationDays + offerDays || fallbackTotalDays);
  const totalCycles = getDealerSubscriptionTotalCycles(subscription);
  const cycleNumber = Math.min(
    Math.max(1, Number(subscription?.cycleNumber || 1)),
    totalCycles,
  );

  if (!startDate || !endDate) {
    return {
      daysTotal,
      daysUsed: 0,
      daysRemaining: daysTotal,
      daysLabel: daysTotal ? `${daysTotal} days after approval` : "Starts after approval",
      paidDurationDays,
      offerDays,
      offerMonths: launchOfferFreeMonths,
      offerLabel: launchOfferLabel,
      offerReason:
        offerDays > 0
          ? `${paidDurationDays} days plan + ${offerDays} days ${launchOfferLabel} = ${daysTotal} days`
          : "",
      cycleNumber,
      totalCycles,
      cycleStartDate,
      cycleEndDate,
      cycleLabel: `Cycle ${cycleNumber} of ${totalCycles}`,
    };
  }

  const elapsedDays = Math.max(
    0,
    Math.floor((startOfDay(now) - startOfDay(startDate)) / MS_PER_DAY)
  );
  const daysUsed = Math.min(daysTotal, elapsedDays);
  const daysRemaining = Math.max(daysTotal - daysUsed, 0);

  return {
    daysTotal,
    daysUsed,
    daysRemaining,
    daysLabel: daysRemaining > 0 ? `${daysRemaining} days remaining` : "Expired",
    paidDurationDays,
    offerDays,
    offerMonths: launchOfferFreeMonths,
    offerLabel: launchOfferLabel,
    offerReason:
      offerDays > 0
        ? `${paidDurationDays} days plan + ${offerDays} days ${launchOfferLabel} = ${daysTotal} days`
        : "",
    cycleNumber,
    totalCycles,
    cycleStartDate,
    cycleEndDate,
    cycleLabel: `Cycle ${cycleNumber} of ${totalCycles}`,
  };
};
