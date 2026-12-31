export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal Server Error";

  if (err.name === "CastError") {
    statusCode = 400;
    if (err.path === "vehicleInfo.brand") {
      message = "Please select a valid brand from the list";
    } else if (err.path === "vehicleInfo.catalogModel") {
      message = "Please select a valid model from the list";
    } else {
      message = "Please check the highlighted field and try again";
    }
  }

  if (err.name === "ValidationError") {
    statusCode = 400;
    const fieldError = Object.values(err.errors || {})[0];
    if (fieldError?.path === "vehicleInfo.brand") {
      message = "Please select a valid brand from the list";
    } else if (fieldError?.path === "vehicleInfo.catalogModel") {
      message = "Please select a valid model from the list";
    } else if (fieldError?.message) {
      message = fieldError.message;
    }
  }

  if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0];
    message = field
      ? `A record with this ${field} already exists`
      : "Duplicate record";
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(err.details ? { details: err.details } : {}),
  });
};
