import { Router } from 'express';
import Application from '../models/Application.js';
import Loan from '../models/Loan.js';
import Payment from '../models/Payment.js';
import Dealer from '../models/Dealer.js';
import AuditLog from '../models/AuditLog.js';
import { protect, allow } from '../middleware/auth.js';
import { asyncHandler } from '../utils/helpers.js';
import { dpd, bucket, overdueAmount, round } from '../utils/emi.js';

const router = Router();
router.use(protect);

router.get(
  '/',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'CREDIT_MANAGER', 'COLLECTION_MANAGER', 'ACCOUNTS_EXECUTIVE', 'RECOVERY_MANAGER', 'AUDITOR'),
  asyncHandler(async (req, res) => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [funnel, activeLoans, dealers, collectedAgg, disbursedAgg] = await Promise.all([
      Application.aggregate([{ $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$loan.amount' } } }]),
      Loan.find({ status: 'ACTIVE' }),
      Dealer.countDocuments({ active: true }),
      Payment.aggregate([{ $match: { status: 'POSTED', date: { $gte: startOfMonth } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
      Loan.aggregate([{ $match: { disbursedOn: { $gte: startOfMonth } } }, { $group: { _id: null, total: { $sum: '$principal' }, count: { $sum: 1 } } }]),
    ]);

    let portfolio = 0, overdue = 0;
    const buckets = { CURRENT: 0, '1-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    for (const l of activeLoans) {
      portfolio += l.outstandingPrincipal || 0;
      const d = dpd(l, now);
      buckets[bucket(d)] += l.outstandingPrincipal || 0;
      if (d > 0) overdue += overdueAmount(l, now);
    }
    const npaExposure = buckets['90+'];
    res.json({
      funnel,
      activeLoans: activeLoans.length,
      activeDealers: dealers,
      portfolioOutstanding: round(portfolio),
      overdueAmount: round(overdue),
      buckets: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, round(v)])),
      grossNpaPercent: portfolio ? round((npaExposure / portfolio) * 100) : 0,
      collectedThisMonth: collectedAgg[0]?.total || 0,
      disbursedThisMonth: disbursedAgg[0]?.total || 0,
      disbursedCountThisMonth: disbursedAgg[0]?.count || 0,
    });
  })
);

router.get(
  '/audit',
  allow('HEAD_OFFICE', 'AUDITOR'),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.entity) filter.entity = req.query.entity;
    res.json(await AuditLog.find(filter).sort('-createdAt').limit(300));
  })
);

export default router;
