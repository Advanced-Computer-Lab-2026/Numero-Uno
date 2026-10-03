// Test-database helper. Tests NEVER touch the dev database ("numero-uno"):
// they use TEST_MONGO_URI (default: numero-uno-test) and refuse to run if the DB name doesn't contain "test".
const os = require('os');
const mongoose = require('mongoose');

const TEST_MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/numero-uno-test';

// Must be called before requiring any app code that reads process.env.
const setTestEnv = () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-secret-do-not-use-in-prod';
  process.env.JWT_EXPIRES_IN = '1h';
};

const assertTestDb = () => {
  const name = mongoose.connection.name || '';
  if (!name.toLowerCase().includes('test')) {
    throw new Error(`Refusing to touch database "${name}": its name must contain "test".`);
  }
};

const connect = async () => {
  await mongoose.connect(TEST_MONGO_URI, {
    serverSelectionTimeoutMS: 4000,
    // Jest's vm sandbox can't run the driver's default dynamic import('os'), which breaks the
    // connection handshake ("Missing required sub-document 'driver'"), so hand it the module.
    runtimeAdapters: { os },
  });
  assertTestDb();
  // Make sure unique indexes exist before the first insert.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
};

// Empties every collection of the test DB (only after the safety check passes).
const clear = async () => {
  assertTestDb();
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
};

const disconnect = () => mongoose.disconnect();

module.exports = { setTestEnv, connect, clear, disconnect, assertTestDb, TEST_MONGO_URI };
