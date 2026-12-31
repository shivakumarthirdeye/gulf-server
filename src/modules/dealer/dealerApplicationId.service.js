import Dealer from "./dealer.model.js";
import {
  ensureSequenceAtLeast,
  getNextSequence,
} from "../../shared/counter/counter.service.js";

const DEALER_APPLICATION_COUNTER_KEY = "DEALER_APPLICATION";
const DEALER_APPLICATION_SEQUENCE_FLOOR = 3000;

const getHighestExistingApplicationSequence = async ({ session = null } = {}) => {
  const pipeline = [
    {
      $match: {
        appId: /^APP-\d+$/,
      },
    },
    {
      $project: {
        sequence: {
          $toInt: {
            $substrBytes: ["$appId", 4, { $strLenBytes: "$appId" }],
          },
        },
      },
    },
    {
      $group: {
        _id: null,
        maxSequence: {
          $max: "$sequence",
        },
      },
    },
  ];

  const aggregate = Dealer.aggregate(pipeline);

  if (session) {
    aggregate.session(session);
  }

  const [result] = await aggregate;

  return Math.max(
    DEALER_APPLICATION_SEQUENCE_FLOOR,
    Number(result?.maxSequence || 0)
  );
};

export const generateDealerApplicationId = async () => {
  const highestExistingSequence = await getHighestExistingApplicationSequence();

  await ensureSequenceAtLeast(
    DEALER_APPLICATION_COUNTER_KEY,
    highestExistingSequence
  );

  const nextSequence = await getNextSequence(
    DEALER_APPLICATION_COUNTER_KEY
  );

  return `APP-${nextSequence}`;
};
