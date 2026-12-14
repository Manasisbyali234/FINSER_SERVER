import { Router } from 'express';
import FinanceCompany from '../models/FinanceCompany.js';
import { protect, allow } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { nextSeq } from '../utils/seq.js';

const router = Router();
router.use(protect);

const STAFF = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER', 'CREDIT_MANAGER', 'ACCOUNTS_EXECUTIVE', 'AUDITOR'];

router.get('/', allow(...STAFF), asyncHandler(async (req, res) => {
  const q = req.query.q ? { name: new RegExp(req.query.q, 'i') } : {};
  res.json(await FinanceCompany.find(q).sort('name'));
}));

router.post('/', allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE'), asyncHandler(async (req, res) => {
  const fc = await FinanceCompany.create({
    ...req.body,
    code: await nextSeq('financeCompany', 'FC', 4),
    createdBy: req.user._id,
  });
  await audit(req, 'CREATE_FINANCE_COMPANY', 'FinanceCompany', fc._id);
  res.status(201).json(fc);
}));

router.patch('/:id', allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE'), asyncHandler(async (req, res) => {
  delete req.body.code;
  const fc = await FinanceCompany.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!fc) throw new HttpError(404, 'Finance company not found');
  await audit(req, 'UPDATE_FINANCE_COMPANY', 'FinanceCompany', fc._id);
  res.json(fc);
}));

export default router;
