import { Router } from 'express';
import Loan from '../models/Loan.js';
import Payment from '../models/Payment.js';
import { protect, allow, readOnlyAuditor } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { nextSeq } from '../utils/seq.js';
import {
  allocatePayment, dpd, bucket, overdueAmount, penaltyDue, outstandingPrincipal, totalRemainingDues, round,
} from '../utils/emi.js';
import { POLICY } from '../config/policy.js';

const router = Router();
router.use(protect, readOnlyAuditor);

const STAFF = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'CREDIT_OFFICER', 'CREDIT_MANAGER', 'ACCOUNTS_EXECUTIVE', 'COLLECTION_MANAGER', 'FIELD_COLLECTOR', 'RECOVERY_MANAGER', 'AUDITOR'];
const COLLECT = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE', 'COLLECTION_MANAGER', 'FIELD_COLLECTOR'];

const summarise = (l, now = new Date()) => {
  const d = dpd(l, now);
  return {
    _id: l._id, loanNo: l.loanNo, customer: l.customer, dealer: l.dealer, vehicleSummary: l.vehicleSummary, regNo: l.regNo,
    principal: l.principal, emi: l.emi, status: l.status, outstandingPrincipal: l.outstandingPrincipal,
    dpd: d, bucket: bucket(d), overdueAmount: overdueAmount(l, now), penaltyDue: penaltyDue(l, now), collector: l.collector,
  };
};

router.get(
  '/',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.user.role === 'FIELD_COLLECTOR') filter.collector = req.user._id;
    if (req.query.q) filter.loanNo = new RegExp(req.query.q, 'i');
    const loans = await Loan.find(filter).populate('customer', 'name phone customerNo').populate('dealer', 'name').sort('-createdAt').limit(300);
    res.json(loans.map((l) => summarise(l)));
  })
);

// Unpaid EMIs: each unpaid/partial installment as a separate row
router.get(
  '/unpaid-emis',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const filter = { status: 'ACTIVE' };
    if (req.user.role === 'FIELD_COLLECTOR') filter.collector = req.user._id;
    const loans = await Loan.find(filter).populate('customer', 'name phone customerNo');
    const rows = [];
    const now = new Date();
    for (const l of loans) {
      for (const s of l.schedule) {
        if (s.status === 'PAID' || s.status === 'WAIVED') continue;
        const due = new Date(s.dueDate);
        const daysOverdue = due < now ? Math.floor((now - due) / 86400000) : 0;
        rows.push({
          loanId: l._id,
          loanNo: l.loanNo,
          customer: l.customer,
          installmentNo: s.no,
          dueDate: s.dueDate,
          emi: s.emi,
          paidAmount: round((s.paidPrincipal || 0) + (s.paidInterest || 0)),
          balance: round(s.emi - (s.paidPrincipal || 0) - (s.paidInterest || 0)),
          status: s.status,
          daysOverdue,
        });
      }
    }
    rows.sort((a, b) => b.daysOverdue - a.daysOverdue || new Date(a.dueDate) - new Date(b.dueDate));
    res.json(rows);
  })
);

// Collections: overdue accounts grouped by DPD bucket
router.get(
  '/overdue/list',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const filter = { status: 'ACTIVE' };
    if (req.user.role === 'FIELD_COLLECTOR') filter.collector = req.user._id;
    const loans = await Loan.find(filter).populate('customer', 'name phone address').populate('collector', 'name');
    const rows = loans.map((l) => ({ ...summarise(l), customer: l.customer, collectorName: l.collector?.name })).filter((r) => r.dpd > 0);
    rows.sort((a, b) => b.dpd - a.dpd);
    const buckets = {};
    for (const r of rows) {
      buckets[r.bucket] = buckets[r.bucket] || { count: 0, amount: 0 };
      buckets[r.bucket].count++;
      buckets[r.bucket].amount = round(buckets[r.bucket].amount + r.overdueAmount);
    }
    res.json({ buckets, rows });
  })
);

router.get(
  '/:id',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const loan = await Loan.findById(req.params.id).populate('customer').populate('dealer', 'name code').populate('collector', 'name');
    if (!loan) throw new HttpError(404, 'Loan not found');
    const payments = await Payment.find({ loan: loan._id }).populate('collectedBy', 'name').sort('-date');
    res.json({
      loan,
      summary: summarise(loan),
      payments,
      totals: { remainingDues: totalRemainingDues(loan), outstandingPrincipal: outstandingPrincipal(loan) },
    });
  })
);

// Post a payment (receipt) – allocation: penalty -> interest -> principal, oldest installment first
router.post(
  '/:id/payments',
  allow(...COLLECT),
  asyncHandler(async (req, res) => {
    const { amount, mode, reference, date, note } = req.body;
    const amt = Number(amount);
    if (!(amt > 0)) throw new HttpError(400, 'Amount must be greater than zero');
    if (!mode) throw new HttpError(400, 'Payment mode is required');
    if (['UPI', 'BANK_TRANSFER', 'CHEQUE', 'NACH', 'ENACH', 'GATEWAY'].includes(mode) && !reference)
      throw new HttpError(400, 'Reference number is required for this payment mode');
    if (mode === 'CASH' && amt > 200000) throw new HttpError(400, 'Cash receipts above 2,00,000 are not permitted');

    const loan = await Loan.findById(req.params.id);
    if (!loan) throw new HttpError(404, 'Loan not found');
    if (loan.status !== 'ACTIVE') throw new HttpError(400, `Loan is ${loan.status}`);

    const asOf = date ? new Date(date) : new Date();
    const maxPayable = round(penaltyDue(loan, asOf) + totalRemainingDues(loan));
    if (amt > maxPayable) throw new HttpError(400, `Amount exceeds total payable (${maxPayable}). Use foreclosure for full closure.`);

    const { allocation } = allocatePayment(loan, amt, asOf);
    await loan.save();
    const payment = await Payment.create({
      receiptNo: await nextSeq('receipt', 'RCP'),
      loan: loan._id, customer: loan.customer, amount: amt, mode, reference, date: asOf, allocation, note, collectedBy: req.user._id,
      gstRate: 0, gstAmount: 0,
    });
    await audit(req, 'PAYMENT', 'Loan', loan._id, { amount: amt, receipt: payment.receiptNo });
    res.status(201).json({ payment, loanStatus: loan.status, outstandingPrincipal: loan.outstandingPrincipal });
  })
);

// Mark a payment as bounced and levy bounce charge
router.post(
  '/:id/payments/:paymentId/bounce',
  allow('HEAD_OFFICE', 'ACCOUNTS_EXECUTIVE', 'COLLECTION_MANAGER'),
  asyncHandler(async (req, res) => {
    const loan = await Loan.findById(req.params.id);
    const pay = await Payment.findOne({ _id: req.params.paymentId, loan: req.params.id });
    if (!loan || !pay) throw new HttpError(404, 'Loan or payment not found');
    if (pay.status !== 'POSTED') throw new HttpError(400, 'Payment already reversed/bounced');
    // Reverse allocation: put principal/interest back on the most recently paid installments
    let { principal = 0, interest = 0 } = pay.allocation || {};
    for (const s of [...loan.schedule].reverse()) {
      if (principal <= 0 && interest <= 0) break;
      const rp = Math.min(principal, s.paidPrincipal);
      const ri = Math.min(interest, s.paidInterest);
      s.paidPrincipal = round(s.paidPrincipal - rp);
      s.paidInterest = round(s.paidInterest - ri);
      principal = round(principal - rp);
      interest = round(interest - ri);
      s.status = s.paidPrincipal + s.paidInterest > 0 ? 'PARTIAL' : 'DUE';
    }
    loan.penaltyPaid = Math.max(round((loan.penaltyPaid || 0) - (pay.allocation?.penalty || 0)), 0);
    // Bounce charge GST @ 18%
    const bounceGst = round(POLICY.bounceCharge * 0.18);
    loan.bounceCharges = round((loan.bounceCharges || 0) + POLICY.bounceCharge);
    loan.outstandingPrincipal = outstandingPrincipal(loan);
    pay.status = 'BOUNCED';
    await Promise.all([loan.save(), pay.save()]);
    await audit(req, 'BOUNCE', 'Payment', pay._id, { receipt: pay.receiptNo });
    res.json({ message: 'Payment bounced and charge levied', bounceCharge: POLICY.bounceCharge, gst: bounceGst });
  })
);

// Foreclosure quote and execution
const foreclosureQuote = (loan, asOf = new Date()) => {
  const principal = outstandingPrincipal(loan);
  const overdueInterest = round(
    loan.schedule.filter((s) => s.status !== 'PAID' && s.status !== 'WAIVED' && new Date(s.dueDate) <= asOf)
      .reduce((a, s) => a + (s.interest - s.paidInterest), 0)
  );
  const penalty = penaltyDue(loan, asOf);
  const charge = round(principal * POLICY.foreclosureChargeRate);
  return { principal, overdueInterest, penalty, charge, total: round(principal + overdueInterest + penalty + charge) };
};

router.get(
  '/:id/foreclosure-quote',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const loan = await Loan.findById(req.params.id);
    if (!loan) throw new HttpError(404, 'Loan not found');
    res.json(foreclosureQuote(loan));
  })
);

router.post(
  '/:id/foreclose',
  allow('HEAD_OFFICE', 'ACCOUNTS_EXECUTIVE', 'BRANCH_MANAGER'),
  asyncHandler(async (req, res) => {
    const { mode, reference } = req.body;
    if (!mode) throw new HttpError(400, 'Payment mode required');
    const loan = await Loan.findById(req.params.id);
    if (!loan) throw new HttpError(404, 'Loan not found');
    if (loan.status !== 'ACTIVE') throw new HttpError(400, `Loan is ${loan.status}`);
    const q = foreclosureQuote(loan);
    for (const s of loan.schedule) if (s.status !== 'PAID') { s.status = 'WAIVED'; }
    loan.status = 'FORECLOSED';
    loan.closedOn = new Date();
    loan.penaltyPaid = round((loan.penaltyPaid || 0) + q.penalty);
    loan.outstandingPrincipal = 0;
    await loan.save();
    const payment = await Payment.create({
      receiptNo: await nextSeq('receipt', 'RCP'), loan: loan._id, customer: loan.customer, amount: q.total, mode,
      reference, kind: 'FORECLOSURE', allocation: { principal: q.principal, interest: q.overdueInterest, penalty: q.penalty + q.charge }, collectedBy: req.user._id,
      gstRate: 18, gstAmount: round(q.charge * 0.18),
    });
    await audit(req, 'FORECLOSE', 'Loan', loan._id, q);
    res.json({ quote: q, payment, status: loan.status });
  })
);

router.post(
  '/:id/noc',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE'),
  asyncHandler(async (req, res) => {
    const loan = await Loan.findById(req.params.id);
    if (!loan) throw new HttpError(404, 'Loan not found');
    if (!['CLOSED', 'FORECLOSED'].includes(loan.status)) throw new HttpError(400, 'NOC can be issued only after authorized closure');
    loan.nocIssued = true;
    await loan.save();
    await audit(req, 'ISSUE_NOC', 'Loan', loan._id);
    res.json({ message: 'NOC issued', loanNo: loan.loanNo });
  })
);

// Collector assignment, visits, promise-to-pay
router.patch(
  '/:id/assign',
  allow('HEAD_OFFICE', 'COLLECTION_MANAGER'),
  asyncHandler(async (req, res) => {
    const loan = await Loan.findByIdAndUpdate(req.params.id, { collector: req.body.collector }, { new: true });
    if (!loan) throw new HttpError(404, 'Loan not found');
    await audit(req, 'ASSIGN_COLLECTOR', 'Loan', loan._id, { collector: req.body.collector });
    res.json(summarise(loan));
  })
);

router.post(
  '/:id/visits',
  allow('COLLECTION_MANAGER', 'FIELD_COLLECTOR', 'HEAD_OFFICE'),
  asyncHandler(async (req, res) => {
    const { note, lat, lng } = req.body;
    const loan = await Loan.findByIdAndUpdate(req.params.id, { $push: { visits: { note, lat, lng, by: req.user._id } } }, { new: true });
    if (!loan) throw new HttpError(404, 'Loan not found');
    res.status(201).json(loan.visits);
  })
);

router.post(
  '/:id/promises',
  allow('COLLECTION_MANAGER', 'FIELD_COLLECTOR', 'HEAD_OFFICE'),
  asyncHandler(async (req, res) => {
    const { date, amount, note } = req.body;
    const loan = await Loan.findByIdAndUpdate(req.params.id, { $push: { promises: { date, amount, note, by: req.user._id } } }, { new: true });
    if (!loan) throw new HttpError(404, 'Loan not found');
    res.status(201).json(loan.promises);
  })
);

// Vehicle / RC tracking
router.patch(
  '/:id/rc',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE', 'CREDIT_OFFICER'),
  asyncHandler(async (req, res) => {
    const loan = await Loan.findById(req.params.id);
    if (!loan) throw new HttpError(404, 'Loan not found');
    Object.assign(loan.rc, req.body);
    await loan.save();
    await audit(req, 'UPDATE_RC', 'Loan', loan._id);
    res.json(loan.rc);
  })
);

export default router;
