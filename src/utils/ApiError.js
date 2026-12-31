function ApiError(statusCode, message, details = null) {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.success = false;
  if (details) {
    error.details = details;
  }

  return error;
}

export default ApiError;
