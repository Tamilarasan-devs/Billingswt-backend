import { errorResponse } from '../utils/apiResponse.js';

const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || err.status || 500;
  if (statusCode >= 500 && process.env.NODE_ENV === 'production') {
    console.error('Request failed', req.method, req.path, err.name);
    return errorResponse(res, statusCode, 'Internal Server Error');
  }
  console.error(err.stack);
  const message = err.message || 'Internal Server Error';

  return errorResponse(res, statusCode, message, err.errors || []);
};

export default errorHandler;
