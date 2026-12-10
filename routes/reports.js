import { Router } from 'express';
import Loan from '../models/Loan.js';
import Payment from '../models/Payment.js';
import Expense from '../models/Expense.js';
import Customer from '../models/Customer.js';
import { protect, allow } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../utils/helpers.js';
import { round, penaltyDue, outstandingPrincipal } from '../utils/emi.js';
import { POLICY } from '../config/policy.js';

const router = Router();
router.use(protect, allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE', 'AUDITOR'));

const dateRange = (query) => {
  const now = new Date();
  const from = query.from ? new Date(query.from) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = query.to ? new Date(query.to) : now;
  to.setHours(23, 59, 59, 999);
  return { from, to };
};

// ── P&L ──────────────────────────────────────────────────────────────────────
router.get(
  '/pnl',
  asyncHandler(async (req, res) => {
    const { from, to } = dateRange(req.query);

    const [payments, disbursed, bounced, expenses] = await Promise.all([
      Payment.find({ status: 'POSTED', date: { $gte: from, $lte: to } }),
      Loan.find({ disbursedOn: { $gte: from, $lte: to } }),
      Payment.find({ status: 'BOUNCED', date: { $gte: from, $lte: to } }),
      Expense.find({ date: { $gte: from, $lte: to } }),
    ]);

    let interestIncome = 0, penaltyIncome = 0, principalCollected = 0, totalDisbursed = 0;
    for (const p of payments) {
      interestIncome = round(interestIncome + (p.allocation?.interest || 0));
      penaltyIncome = round(penaltyIncome + (p.allocation?.penalty || 0));
      principalCollected = round(principalCollected + (p.allocation?.principal || 0));
    }
    for (const l of disbursed) totalDisbursed = round(totalDisbursed + (l.principal || 0));

    const bounceChargeIncome = round(bounced.length * POLICY.bounceCharge);
    const totalIncome = round(interestIncome + penaltyIncome + bounceChargeIncome);

    // Cost of funds: 8% p.a. on disbursed principal for the period
    const days = Math.max(1, Math.floor((to - from) / 86400000));
    const costOfFunds = round(totalDisbursed * 0.08 * (days / 365));

    // Office expenses grouped by category
    const expByCategory = {};
    let totalOfficeExpenses = 0;
    for (const e of expenses) {
      expByCategory[e.category] = round((expByCategory[e.category] || 0) + e.amount);
      totalOfficeExpenses = round(totalOfficeExpenses + e.amount);
    }

    const totalExpenses = round(costOfFunds + totalOfficeExpenses);
    const netProfit = round(totalIncome - totalExpenses);

    res.json({
      period: { from, to },
      income: { interestIncome, penaltyIncome, bounceChargeIncome, totalIncome },
      expenses: { costOfFunds, officeExpenses: expByCategory, totalOfficeExpenses, totalExpenses },
      netProfit,
      memo: { principalCollected, totalDisbursed, paymentsCount: payments.length },
    });
  })
);

// ── Balance Sheet ─────────────────────────────────────────────────────────────
router.get(
  '/balance-sheet',
  asyncHandler(async (req, res) => {
    const { from, to } = dateRange(req.query);
    const now = new Date();

    const [allLoans, paymentsInPeriod] = await Promise.all([
      Loan.find({}),
      Payment.find({ status: 'POSTED', date: { $gte: from, $lte: to } }),
    ]);

    let loanBook = 0, totalDisbursed = 0, closedPrincipal = 0;
    let activeCount = 0, closedCount = 0, foreclosedCount = 0;
    let accruedInterest = 0, accruedPenalty = 0;

    for (const l of allLoans) {
      totalDisbursed = round(totalDisbursed + (l.principal || 0));
      if (l.status === 'ACTIVE') {
        loanBook = round(loanBook + (l.outstandingPrincipal || 0));
        accruedInterest = round(accruedInterest + l.schedule.reduce((a, s) => {
          if (s.status === 'PAID' || s.status === 'WAIVED') return a;
          return a + (s.interest - (s.paidInterest || 0));
        }, 0));
        accruedPenalty = round(accruedPenalty + penaltyDue(l, now));
        activeCount++;
      } else if (l.status === 'CLOSED') { closedPrincipal = round(closedPrincipal + (l.principal || 0)); closedCount++; }
      else if (l.status === 'FORECLOSED') { closedPrincipal = round(closedPrincipal + (l.principal || 0)); foreclosedCount++; }
    }

    let cashCollected = 0;
    for (const p of paymentsInPeriod) cashCollected = round(cashCollected + p.amount);

    const assets = {
      loanBook,
      accruedInterestReceivable: accruedInterest,
      accruedPenaltyReceivable: accruedPenalty,
      cashAndEquivalents: cashCollected,
      totalAssets: round(loanBook + accruedInterest + accruedPenalty + cashCollected),
    };
    const borrowings = round(totalDisbursed - closedPrincipal);
    const liabilities = { borrowings, totalLiabilities: borrowings };
    const equity = round(assets.totalAssets - liabilities.totalLiabilities);

    res.json({
      asOf: to, assets, liabilities, equity,
      memo: { activeLoans: activeCount, closedLoans: closedCount, foreclosedLoans: foreclosedCount, totalDisbursed },
    });
  })
);

// ── Customer Ledger ───────────────────────────────────────────────────────────
// Returns every debit (EMI due) and credit (payment received) for a customer across all loans
router.get(
  '/ledger/:customerId',
  asyncHandler(async (req, res) => {
    const customer = await Customer.findById(req.params.customerId).select('name customerNo phone');
    if (!customer) throw new HttpError(404, 'Customer not found');

    const loans = await Loan.find({ customer: req.params.customerId });
    const payments = await Payment.find({ customer: req.params.customerId, status: 'POSTED' }).sort('date');

    const entries = [];

    for (const loan of loans) {
      // Disbursement entry
      entries.push({
        date: loan.disbursedOn || loan.createdAt,
        type: 'DISBURSEMENT',
        loanNo: loan.loanNo,
        description: `Loan disbursed — ${loan.vehicleSummary || loan.loanNo}`,
        debit: loan.principal,
        credit: 0,
        loanId: loan._id,
      });

      // EMI schedule entries (each installment = debit when due)
      for (const s of loan.schedule) {
        entries.push({
          date: s.dueDate,
          type: 'EMI_DUE',
          loanNo: loan.loanNo,
          installmentNo: s.no,
          description: `EMI #${s.no} due`,
          debit: s.emi,
          credit: 0,
          status: s.status,
          loanId: loan._id,
        });
      }
    }

    // Payment (credit) entries
    for (const p of payments) {
      const loan = loans.find((l) => String(l._id) === String(p.loan));
      entries.push({
        date: p.date,
        type: 'PAYMENT',
        loanNo: loan?.loanNo || '',
        receiptNo: p.receiptNo,
        description: `Payment received — ${p.mode}${p.reference ? ' / ' + p.reference : ''}`,
        debit: 0,
        credit: p.amount,
        allocation: p.allocation,
        loanId: p.loan,
      });
    }

    // Sort by date
    entries.sort((a, b) => new Date(a.date) - new Date(b.date));

    // Running balance (debit = amount owed, credit = amount paid; balance = cumulative debit - credit)
    let balance = 0;
    for (const e of entries) {
      if (e.type === 'EMI_DUE') continue; // EMI_DUE are informational; balance driven by disbursement vs payments
      balance = round(balance + e.debit - e.credit);
      e.balance = balance;
    }

    // Summary
    const totalDisbursed = loans.reduce((a, l) => round(a + (l.principal || 0)), 0);
    const totalPaid = payments.reduce((a, p) => round(a + p.amount), 0);
    const outstanding = loans.filter((l) => l.status === 'ACTIVE').reduce((a, l) => round(a + (l.outstandingPrincipal || 0)), 0);

    res.json({
      customer,
      loans: loans.map((l) => ({ _id: l._id, loanNo: l.loanNo, principal: l.principal, status: l.status, outstandingPrincipal: l.outstandingPrincipal })),
      entries,
      summary: { totalDisbursed, totalPaid, outstanding },
    });
  })
);

// ── Loan Statement ───────────────────────────────────────────────────────────
// Paid, remaining, GST breakdown for a single loan
router.get(
  '/loan-statement/:loanId',
  asyncHandler(async (req, res) => {
    const loan = await Loan.findById(req.params.loanId)
      .populate('customer', 'name customerNo phone')
      .populate('dealer', 'name');
    if (!loan) throw new HttpError(404, 'Loan not found');

    const payments = await Payment.find({ loan: loan._id, status: 'POSTED' }).sort('date');
    const now = new Date();

    const totalPaidPrincipal = round(payments.reduce((a, p) => a + (p.allocation?.principal || 0), 0));
    const totalPaidInterest  = round(payments.reduce((a, p) => a + (p.allocation?.interest  || 0), 0));
    const totalPaidPenalty   = round(payments.reduce((a, p) => a + (p.allocation?.penalty   || 0), 0));
    const totalGstCollected  = round(payments.reduce((a, p) => a + (p.gstAmount || 0), 0));
    const totalPaid          = round(payments.reduce((a, p) => a + p.amount, 0));

    const remainingPrincipal = outstandingPrincipal(loan);
    const remainingInterest  = round(
      loan.schedule
        .filter((s) => s.status !== 'PAID' && s.status !== 'WAIVED')
        .reduce((a, s) => a + (s.interest - (s.paidInterest || 0)), 0)
    );
    const penaltyOutstanding = penaltyDue(loan, now);
    const totalRemaining     = round(remainingPrincipal + remainingInterest + penaltyOutstanding);

    const paidEmiCount  = loan.schedule.filter((s) => s.status === 'PAID').length;
    const totalEmiCount = loan.schedule.length;

    // GST breakdown per payment
    const gstLines = payments
      .filter((p) => (p.gstAmount || 0) > 0)
      .map((p) => ({
        receiptNo: p.receiptNo,
        date: p.date,
        kind: p.kind,
        taxableAmount: round(p.amount - (p.gstAmount || 0)),
        gstRate: p.gstRate,
        gstAmount: p.gstAmount,
      }));

    res.json({
      loan: {
        loanNo: loan.loanNo, customer: loan.customer, dealer: loan.dealer,
        vehicleSummary: loan.vehicleSummary, regNo: loan.regNo,
        principal: loan.principal, rate: loan.rate, tenure: loan.tenure,
        method: loan.method, emi: loan.emi, disbursedOn: loan.disbursedOn,
        status: loan.status,
      },
      paid: { principal: totalPaidPrincipal, interest: totalPaidInterest, penalty: totalPaidPenalty, gst: totalGstCollected, total: totalPaid },
      remaining: { principal: remainingPrincipal, interest: remainingInterest, penalty: penaltyOutstanding, total: totalRemaining },
      schedule: { paid: paidEmiCount, total: totalEmiCount, remaining: totalEmiCount - paidEmiCount },
      gstLines,
      payments,
    });
  })
);

// ── Collection Report ─────────────────────────────────────────────────────────
// All payments in a date range with allocation details
router.get(
  '/collection-report',
  asyncHandler(async (req, res) => {
    const { from, to } = dateRange(req.query);
    const filter = { status: 'POSTED', date: { $gte: from, $lte: to } };
    if (req.query.mode) filter.mode = req.query.mode;

    const payments = await Payment.find(filter)
      .populate('loan', 'loanNo')
      .populate('customer', 'name customerNo phone')
      .populate('collectedBy', 'name')
      .sort('-date');

    let totPrincipal = 0, totInterest = 0, totPenalty = 0, totGst = 0, totAmount = 0;
    for (const p of payments) {
      totPrincipal = round(totPrincipal + (p.allocation?.principal || 0));
      totInterest  = round(totInterest  + (p.allocation?.interest  || 0));
      totPenalty   = round(totPenalty   + (p.allocation?.penalty   || 0));
      totGst       = round(totGst       + (p.gstAmount || 0));
      totAmount    = round(totAmount    + p.amount);
    }

    res.json({
      period: { from, to },
      totals: { principal: totPrincipal, interest: totInterest, penalty: totPenalty, gst: totGst, amount: totAmount, count: payments.length },
      payments,
    });
  })
);

// ── GST Summary ───────────────────────────────────────────────────────────────
// GST collected grouped by month and kind
router.get(
  '/gst-summary',
  asyncHandler(async (req, res) => {
    const { from, to } = dateRange(req.query);
    const payments = await Payment.find({ status: 'POSTED', gstAmount: { $gt: 0 }, date: { $gte: from, $lte: to } })
      .populate('loan', 'loanNo')
      .populate('customer', 'name customerNo')
      .sort('date');

    const byMonth = {};
    let grandTotal = 0;
    for (const p of payments) {
      const key = new Date(p.date).toISOString().slice(0, 7); // YYYY-MM
      byMonth[key] = byMonth[key] || { month: key, taxable: 0, gst: 0, count: 0 };
      byMonth[key].taxable = round(byMonth[key].taxable + (p.amount - (p.gstAmount || 0)));
      byMonth[key].gst     = round(byMonth[key].gst     + (p.gstAmount || 0));
      byMonth[key].count++;
      grandTotal = round(grandTotal + (p.gstAmount || 0));
    }

    res.json({
      period: { from, to },
      byMonth: Object.values(byMonth),
      grandTotalGst: grandTotal,
      lines: payments.map((p) => ({
        receiptNo: p.receiptNo, date: p.date, loanNo: p.loan?.loanNo,
        customer: p.customer, kind: p.kind, mode: p.mode,
        amount: p.amount, gstRate: p.gstRate, gstAmount: p.gstAmount,
        taxable: round(p.amount - (p.gstAmount || 0)),
      })),
    });
  })
);

export default router;

