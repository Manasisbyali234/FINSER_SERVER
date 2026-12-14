import { Router } from 'express';
import Dealer from '../models/Dealer.js';
import Application from '../models/Application.js';
import Loan from '../models/Loan.js';
import { protect, allow, readOnlyAuditor } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { nextSeq } from '../utils/seq.js';

const router = Router();
router.use(protect, readOnlyAuditor);

const STAFF = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER', 'CREDIT_MANAGER', 'ACCOUNTS_EXECUTIVE', 'AUDITOR'];

router.get('/', allow(...STAFF), asyncHandler(async (req, res) => {
  const q = req.query.q ? { $or: [{ name: new RegExp(req.query.q, 'i') }, { code: new RegExp(req.query.q, 'i') }] } : {};
  if (req.query.active !== undefined) q.active = req.query.active === 'true';
  res.json(await Dealer.find(q).sort('name'));
}));

router.post('/', allow('HEAD_OFFICE', 'BRANCH_MANAGER'), asyncHandler(async (req, res) => {
  // Duplicate check on GSTIN
  if (req.body.gstin) {
    const existing = await Dealer.findOne({ gstin: req.body.gstin });
    if (existing) throw new HttpError(409, `Dealer with GSTIN ${req.body.gstin} already exists`);
  }
  const dealer = await Dealer.create({
    ...req.body,
    code: await nextSeq('dealer', 'DLR', 4),
    createdBy: req.user._id,
  });
  await audit(req, 'CREATE_DEALER', 'Dealer', dealer._id);
  res.status(201).json(dealer);
}));

router.patch('/:id', allow('HEAD_OFFICE', 'BRANCH_MANAGER'), asyncHandler(async (req, res) => {
  delete req.body.code;
  const dealer = await Dealer.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!dealer) throw new HttpError(404, 'Dealer not found');
  await audit(req, 'UPDATE_DEALER', 'Dealer', dealer._id);
  res.json(dealer);
}));

router.delete('/:id', allow('HEAD_OFFICE'), asyncHandler(async (req, res) => {
  const dealer = await Dealer.findByIdAndDelete(req.params.id);
  if (!dealer) throw new HttpError(404, 'Dealer not found');
  await audit(req, 'DELETE_DEALER', 'Dealer', dealer._id);
  res.json({ message: 'Dealer deleted' });
}));

// Dealer-wise performance and commission
router.get('/:id/performance', allow(...STAFF), asyncHandler(async (req, res) => {
  const dealer = await Dealer.findById(req.params.id);
  if (!dealer) throw new HttpError(404, 'Dealer not found');
  const applications = await Application.countDocuments({ dealer: dealer._id });
  const loans = await Loan.find({ dealer: dealer._id }).select('principal');
  const disbursed = loans.reduce((a, l) => a + (l.principal || 0), 0);
  res.json({
    dealer: dealer.name,
    applications,
    disbursedLoans: loans.length,
    disbursedAmount: disbursed,
    commissionPayable: Math.round(((disbursed * dealer.commissionPercent) / 100) * 100) / 100,
  });
}));

export default router;
