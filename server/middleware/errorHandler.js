const AppError = require('../utils/AppError');
const { fail } = require('../utils/response');

const notFound = (_req, res) => fail(res, 404, 'Route not found.');

// Express 5 forwards errors thrown/rejected in handlers here automatically.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) return fail(res, err.status, err.message);
  if (['MongoServerSelectionError', 'MongooseServerSelectionError', 'MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoTopologyClosedError'].includes(err.name)) {
    console.error('Database temporarily unavailable:', err.name);
    return fail(res, 503, 'The database connection is temporarily unavailable. Please try again shortly.');
  }
  if (err.name === 'VersionError') return fail(res, 409, 'This record changed while you were editing it. Reload and try again.');

  if (err.type === 'entity.parse.failed') return fail(res, 400, 'Request body is not valid JSON.');
  if (err.type === 'entity.too.large') return fail(res, 413, 'Request body is too large.');

  console.error(err);
  return fail(res, 500, 'Something went wrong on our side. Please try again.');
};

module.exports = { notFound, errorHandler };
