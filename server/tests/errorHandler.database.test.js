const { errorHandler } = require('../middleware/errorHandler');
const AppError = require('../utils/AppError');

describe('temporary database failures', () => {
  let res;
  beforeEach(() => { res = { status: jest.fn().mockReturnThis(), json: jest.fn() }; jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());
  test.each(['MongoServerSelectionError', 'MongoNetworkTimeoutError', 'MongooseServerSelectionError'])('%s returns a safe retryable error', name => {
    errorHandler({ name, message: 'private connection details' }, {}, res, () => {});
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json.mock.calls[0][0]).toEqual({ success: false, error: 'The database connection is temporarily unavailable. Please try again shortly.' });
  });
  test('keeps business validation errors intact', () => {
    errorHandler(new AppError(409, 'Only pending requests can be withdrawn.'), {}, res, () => {});
    expect(res.status).toHaveBeenCalledWith(409);
  });
});
