import Notification from "../notification.model.js";

export const getDayWindowFromNow = (daysFromNow) => {
  const start = new Date();
  start.setDate(start.getDate() + daysFromNow);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setHours(23, 59, 59, 999);

  return { start, end };
};

export const hasNotificationForEntity = async ({ type, entityKey, entityId }) => {
  return Notification.exists({
    type,
    [`data.${entityKey}`]: String(entityId),
  });
};

export const runJobSafely = async (jobName, job) => {
  try {
    const result = await job();
    return {
      jobName,
      success: true,
      result,
    };
  } catch (error) {
    console.error(`[notification-job:${jobName}]`, error);
    return {
      jobName,
      success: false,
      error: error.message,
    };
  }
};
