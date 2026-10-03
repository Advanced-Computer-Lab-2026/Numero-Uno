// The one response envelope every endpoint uses (see guc-scheduling-conventions):
//   { success: true,  data: { ... } }
//   { success: false, error: "Human-readable message" }
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

const fail = (res, status, error) => res.status(status).json({ success: false, error });

module.exports = { ok, fail };
