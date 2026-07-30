import { errorResponse } from '../utils/apiResponse.js';

const errorHandler = (err, req, res, next) => {
  console.error(err.stack);

  const statusCode = err.statusCode || 500;
  const message = err.message || 'Internal Server Error';

  return errorResponse(res, statusCode, message, err.errors || []);
};

export default errorHandler;
