import { Router } from 'express';
import Expense from '../models/Expense.js';
import { protect, allow } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { nextSeq } from '../utils/seq.js';

const router = Router();
router.use(protect);

const ALLOWED = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE', 'AUDITOR'];

router.get(
  '/',
  allow(...ALLOWED),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.from || req.query.to) {
      filter.date = {};
      if (req.query.from) filter.date.$gte = new Date(req.query.from);
      if (req.query.to) { const t = new Date(req.query.to); t.setHours(23, 59, 59, 999); filter.date.$lte = t; }
    }
    if (req.query.category) filter.category = req.query.category;
    res.json(await Expense.find(filter).populate('addedBy', 'name').sort('-date').limit(500));
  })
);

router.post(
  '/',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE'),
  asyncHandler(async (req, res) => {
    const exp = await Expense.create({
      ...req.body,
      expenseNo: await nextSeq('expense', 'EXP'),
      addedBy: req.user._id,
    });
    await audit(req, 'CREATE_EXPENSE', 'Expense', exp._id, { amount: exp.amount, category: exp.category });
    res.status(201).json(exp);
  })
);

router.delete(
  '/:id',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER'),
  asyncHandler(async (req, res) => {
    const exp = await Expense.findByIdAndDelete(req.params.id);
    if (!exp) throw new HttpError(404, 'Expense not found');
    await audit(req, 'DELETE_EXPENSE', 'Expense', exp._id);
    res.json({ message: 'Deleted' });
  })
);

export default router;
