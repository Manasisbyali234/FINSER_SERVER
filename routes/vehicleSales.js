import { Router } from 'express';
import VehicleSale from '../models/VehicleSale.js';
import Dealer from '../models/Dealer.js';
import { protect, allow } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { nextSeq } from '../utils/seq.js';

const router = Router();
router.use(protect);

const STAFF = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER', 'CREDIT_MANAGER', 'ACCOUNTS_EXECUTIVE', 'AUDITOR'];
const WRITE = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'ACCOUNTS_EXECUTIVE'];

function computeStatus(sale) {
  const total = sale.totalInvoiceAmount || 0;
  const received = (sale.downPayment || 0) + (sale.financeReceivedTotal || 0);
  if (sale.status === 'CANCELLED') return 'CANCELLED';
  if (received <= 0) return 'PENDING';
  if (received >= total) return 'PAID';
  return 'PARTIALLY_PAID';
}

// ── STATIC routes MUST come before /:id ──────────────────────────────────────

// Dashboard summary
router.get('/summary/dashboard', allow(...STAFF), asyncHandler(async (req, res) => {
  const [dealerCount, sales] = await Promise.all([
    Dealer.countDocuments({ active: true }),
    VehicleSale.find({}),
  ]);

  let totalSalesAmt = 0, totalDownPayment = 0, totalFinanceApproved = 0, totalFinanceReceived = 0;
  for (const s of sales) {
    totalSalesAmt += s.totalInvoiceAmount || 0;
    totalDownPayment += s.downPayment || 0;
    totalFinanceApproved += s.financeApprovedAmount || 0;
    totalFinanceReceived += s.financeReceivedTotal || 0;
  }

  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  const monthlySales = {};
  for (const s of sales) {
    if (new Date(s.invoiceDate) < sixMonthsAgo) continue;
    const key = new Date(s.invoiceDate).toISOString().slice(0, 7);
    monthlySales[key] = monthlySales[key] || { month: key, count: 0, amount: 0 };
    monthlySales[key].count++;
    monthlySales[key].amount += s.totalInvoiceAmount || 0;
  }

  res.json({
    totalDealers: dealerCount,
    totalVehicles: sales.length,
    totalSalesAmt,
    totalDownPayment,
    totalFinanceApproved,
    totalFinanceReceived,
    financePending: totalFinanceApproved - totalFinanceReceived,
    totalOutstanding: Math.max(0, totalSalesAmt - totalDownPayment - totalFinanceReceived),
    monthlySales: Object.values(monthlySales).sort((a, b) => a.month.localeCompare(b.month)),
  });
}));

// Dealer ledger
router.get('/ledger/dealer/:dealerId', allow(...STAFF), asyncHandler(async (req, res) => {
  const dealer = await Dealer.findById(req.params.dealerId);
  if (!dealer) throw new HttpError(404, 'Dealer not found');

  const filter = { dealer: req.params.dealerId };
  if (req.query.from || req.query.to) {
    filter.invoiceDate = {};
    if (req.query.from) filter.invoiceDate.$gte = new Date(req.query.from);
    if (req.query.to) { const t = new Date(req.query.to); t.setHours(23, 59, 59, 999); filter.invoiceDate.$lte = t; }
  }

  const sales = await VehicleSale.find(filter).populate('financeCompany', 'name').sort('invoiceDate');

  const entries = [];
  let balance = dealer.openingBalance || 0;
  let totalSales = 0, totalDownPayment = 0, totalFinanceReceived = 0;

  entries.push({
    date: dealer.createdAt, txnId: 'OB', invoiceNo: '-', customer: '-', vehicle: '-',
    description: 'Opening Balance', debit: 0, credit: 0, balance, status: 'POSTED', type: 'OPENING_BALANCE',
  });

  for (const sale of sales) {
    balance += sale.totalInvoiceAmount;
    totalSales += sale.totalInvoiceAmount;
    entries.push({
      date: sale.invoiceDate, txnId: sale.saleNo, invoiceNo: sale.invoiceNo || sale.saleNo,
      customer: sale.customerName,
      vehicle: `${sale.brand || ''} ${sale.model || ''}`.trim() || sale.vehicleType,
      description: `Vehicle Sale — ${sale.invoiceNo || sale.saleNo}`,
      debit: sale.totalInvoiceAmount, credit: 0, balance, status: sale.status,
      type: 'VEHICLE_SALE', saleId: sale._id,
    });

    if (sale.downPayment > 0) {
      balance -= sale.downPayment;
      totalDownPayment += sale.downPayment;
      entries.push({
        date: sale.invoiceDate, txnId: `${sale.saleNo}-DP`, invoiceNo: sale.invoiceNo || sale.saleNo,
        customer: sale.customerName,
        vehicle: `${sale.brand || ''} ${sale.model || ''}`.trim() || sale.vehicleType,
        description: 'Customer Down Payment', debit: 0, credit: sale.downPayment,
        balance, status: 'POSTED', type: 'CUSTOMER_DOWN_PAYMENT', saleId: sale._id,
      });
    }

    for (const fp of sale.financePayments) {
      balance -= fp.amount;
      totalFinanceReceived += fp.amount;
      entries.push({
        date: fp.paymentDate, txnId: fp.txnId, invoiceNo: sale.invoiceNo || sale.saleNo,
        customer: sale.customerName,
        vehicle: `${sale.brand || ''} ${sale.model || ''}`.trim() || sale.vehicleType,
        description: `Finance Payment — ${sale.financeCompany?.name || 'Finance Co.'} (${fp.mode})`,
        debit: 0, credit: fp.amount, balance, status: 'POSTED',
        type: 'FINANCE_PAYMENT', saleId: sale._id, reference: fp.reference,
      });
    }
  }

  entries.sort((a, b) => new Date(a.date) - new Date(b.date));

  const totalFinancePending = sales.reduce((s, sale) =>
    s + Math.max(0, (sale.financeApprovedAmount || 0) - (sale.financeReceivedTotal || 0)), 0);

  res.json({
    dealer: { _id: dealer._id, name: dealer.name, code: dealer.code, city: dealer.city },
    summary: {
      openingBalance: dealer.openingBalance || 0,
      totalSales, totalDownPayment, totalFinanceReceived,
      totalDebit: totalSales,
      totalCredit: totalDownPayment + totalFinanceReceived,
      financePending: totalFinancePending,
      closingBalance: balance,
    },
    entries,
  });
}));

// Finance company ledger
router.get('/ledger/finance/:fcId', allow(...STAFF), asyncHandler(async (req, res) => {
  const filter = { financeCompany: req.params.fcId };
  if (req.query.from || req.query.to) {
    filter.invoiceDate = {};
    if (req.query.from) filter.invoiceDate.$gte = new Date(req.query.from);
    if (req.query.to) { const t = new Date(req.query.to); t.setHours(23, 59, 59, 999); filter.invoiceDate.$lte = t; }
  }

  const sales = await VehicleSale.find(filter).populate('dealer', 'name code').sort('invoiceDate');

  let totalApproved = 0, totalReceived = 0;
  const rows = sales.map((sale) => {
    totalApproved += sale.financeApprovedAmount || 0;
    totalReceived += sale.financeReceivedTotal || 0;
    return {
      date: sale.invoiceDate,
      dealer: sale.dealer?.name,
      customer: sale.customerName,
      invoiceNo: sale.invoiceNo || sale.saleNo,
      loanNo: sale.loanAccountNo || sale.financeAppNo || '-',
      approvedAmount: sale.financeApprovedAmount || 0,
      receivedAmount: sale.financeReceivedTotal || 0,
      pendingAmount: Math.max(0, (sale.financeApprovedAmount || 0) - (sale.financeReceivedTotal || 0)),
      status: sale.status,
      saleId: sale._id,
    };
  });

  res.json({
    summary: {
      totalApplications: sales.length,
      totalApproved,
      totalReceived,
      pendingDisbursement: totalApproved - totalReceived,
    },
    rows,
  });
}));

// ── List / search ─────────────────────────────────────────────────────────────
router.get('/', allow(...STAFF), asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.dealer) filter.dealer = req.query.dealer;
  if (req.query.financeCompany) filter.financeCompany = req.query.financeCompany;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.q) {
    const re = new RegExp(req.query.q, 'i');
    filter.$or = [{ customerName: re }, { invoiceNo: re }, { saleNo: re }, { regNo: re }];
  }
  if (req.query.from || req.query.to) {
    filter.invoiceDate = {};
    if (req.query.from) filter.invoiceDate.$gte = new Date(req.query.from);
    if (req.query.to) { const t = new Date(req.query.to); t.setHours(23, 59, 59, 999); filter.invoiceDate.$lte = t; }
  }
  const sales = await VehicleSale.find(filter)
    .populate('dealer', 'name code')
    .populate('financeCompany', 'name code')
    .sort('-invoiceDate')
    .limit(500);
  res.json(sales);
}));

// Create sale
router.post('/', allow(...WRITE), asyncHandler(async (req, res) => {
  const body = { ...req.body };
  body.saleNo = await nextSeq('vehicleSale', 'VS', 5);
  body.createdBy = req.user._id;
  body.financeReceivedTotal = 0;
  body.financePayments = [];
  if (!body.totalInvoiceAmount) {
    body.totalInvoiceAmount = (body.vehiclePrice || 0) + (body.gstAmount || 0) - (body.discount || 0);
  }
  body.status = computeStatus(body);
  const sale = await VehicleSale.create(body);
  await audit(req, 'CREATE_VEHICLE_SALE', 'VehicleSale', sale._id);
  res.status(201).json(sale);
}));

// ── Dynamic /:id routes AFTER all static routes ───────────────────────────────

// Get single sale
router.get('/:id', allow(...STAFF), asyncHandler(async (req, res) => {
  const sale = await VehicleSale.findById(req.params.id)
    .populate('dealer', 'name code phone')
    .populate('financeCompany', 'name code')
    .populate('financePayments.recordedBy', 'name');
  if (!sale) throw new HttpError(404, 'Sale not found');
  res.json(sale);
}));

// Update sale
router.patch('/:id', allow(...WRITE), asyncHandler(async (req, res) => {
  delete req.body.saleNo;
  delete req.body.financePayments;
  delete req.body.financeReceivedTotal;
  const sale = await VehicleSale.findById(req.params.id);
  if (!sale) throw new HttpError(404, 'Sale not found');
  Object.assign(sale, req.body);
  if (!sale.totalInvoiceAmount) {
    sale.totalInvoiceAmount = (sale.vehiclePrice || 0) + (sale.gstAmount || 0) - (sale.discount || 0);
  }
  sale.status = computeStatus(sale);
  await sale.save();
  await audit(req, 'UPDATE_VEHICLE_SALE', 'VehicleSale', sale._id);
  res.json(sale);
}));

// Record a finance payment
router.post('/:id/finance-payments', allow(...WRITE), asyncHandler(async (req, res) => {
  const sale = await VehicleSale.findById(req.params.id);
  if (!sale) throw new HttpError(404, 'Sale not found');
  if (sale.status === 'CANCELLED') throw new HttpError(400, 'Cannot add payment to cancelled sale');

  const amount = Number(req.body.amount);
  if (!amount || amount <= 0) throw new HttpError(400, 'Payment amount must be positive');

  const txnId = await nextSeq('financePayment', 'FP', 6);
  sale.financePayments.push({
    txnId,
    paymentDate: req.body.paymentDate || new Date(),
    amount,
    mode: req.body.mode || 'NEFT',
    reference: req.body.reference || '',
    bankName: req.body.bankName || '',
    remarks: req.body.remarks || '',
    recordedBy: req.user._id,
  });
  sale.financeReceivedTotal = sale.financePayments.reduce((s, p) => s + p.amount, 0);
  sale.status = computeStatus(sale);
  await sale.save();
  await audit(req, 'RECORD_FINANCE_PAYMENT', 'VehicleSale', sale._id, { txnId, amount });
  res.status(201).json(sale);
}));

export default router;
