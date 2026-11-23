const mongoose = require('mongoose');

function isStandaloneTopology() {
  const servers = mongoose.connection?.client?.topology?.description?.servers;
  if (!servers || servers.size === 0) return false;
  return [...servers.values()].every((server) => server.type === 'Standalone');
}

// On a standalone MongoDB instance (no replica set), serialize transactional units in-process so concurrent
// requests (e.g. double-submit reversal or approval) cannot interleave and double-apply writes.
let standaloneQueue = Promise.resolve();
function runSerialized(work) {
  const next = standaloneQueue.then(
    () => work(null),
    () => work(null),
  );
  standaloneQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

// Runs `work(session)` inside a MongoDB transaction on replica sets / Atlas, and runs `work(null)` serialized
// cleanly when connected to a local standalone MongoDB instance.
async function runTransaction(work) {
  if (isStandaloneTopology()) {
    return runSerialized(work);
  }
  try {
    return await mongoose.connection.transaction(work);
  } catch (error) {
    const isStandaloneError =
      error?.code === 20 ||
      /Transaction numbers are only allowed on a replica set member or mongos/i.test(error?.message || '');
    if (!isStandaloneError) throw error;
    return runSerialized(work);
  }
}

module.exports = { runTransaction };
