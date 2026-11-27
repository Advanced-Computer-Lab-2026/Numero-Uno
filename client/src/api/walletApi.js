import { request } from './apiClient'

// Req 89. The server decides whose wallet this is from the token; no student id is ever sent.
// Resolves with { balance, currency, transactions: [{ id, type, amount, balanceAfter, reference: { kind, id },
// description, createdAt }] }, newest first.
export const getMyWallet = (token, signal) => request('/wallet', { token, signal })
