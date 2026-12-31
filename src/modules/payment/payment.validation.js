import Joi from "joi";

export const tapReturnSchema = Joi.object({
  tap_id: Joi.string().trim().max(120).required(),
});

export const paymentStatusParamSchema = Joi.object({
  paymentId: Joi.string().trim().uppercase().max(40).required(),
});
