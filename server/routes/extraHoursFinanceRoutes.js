const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { ok } = require('../utils/response');
const finance = require('../services/extraHoursFinanceService');
router.use(authenticate, authorize('coordinator', 'administrator'));
// Req 98-100: list, search and filter extra-hours financial records.
router.get('/records', async (req, res) => ok(res, await finance.list(req.user, req.query)));
// Req 127: all records matching the same search and filters, as a CSV download (registered before /records/:id).
router.get('/records/export', async (req, res) => {
  const { csv, fileName, count } = await finance.exportCsv(req.user, req.query);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileName}"`,
    'X-Record-Count': String(count), 'Access-Control-Expose-Headers': 'Content-Disposition, X-Record-Count' });
  return res.send(csv);
});
// Req 101: one record's details.
router.get('/records/:id', async (req, res) => ok(res, { record: await finance.get(req.user, req.params.id) }));
// Req 102: refund a paid charge to the wallet or cancel an unpaid deferred charge.
router.post('/:id/reverse', async (req, res) => ok(res, await require('../services/extraHoursReversalService').reverse(req.user, req.params.id, req.body)));
module.exports = router;
