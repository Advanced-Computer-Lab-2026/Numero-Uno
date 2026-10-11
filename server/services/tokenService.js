const jwt = require('jsonwebtoken');

const ALGORITHM = 'HS256';

const getSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set.');
  return secret;
};

// The token only identifies the user (`sub`) and the user's tokenVersion at issue time. Role and active
// status are always re-read from the database by the auth middleware, so a stale token can never keep
// old permissions, and a logout (which bumps tokenVersion) makes every earlier token useless.
const signToken = (user) =>
  jwt.sign({ sub: String(user._id), tokenVersion: user.tokenVersion ?? 0 }, getSecret(), {
    algorithm: ALGORITHM,
    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
  });

// Throws if the token is malformed, tampered with or expired.
const verifyToken = (token) => jwt.verify(token, getSecret(), { algorithms: [ALGORITHM] });

module.exports = { signToken, verifyToken };
