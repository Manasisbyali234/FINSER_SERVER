import { Router } from 'express';
import Application from '../models/Application.js';
import Customer from '../models/Customer.js';
import Loan from '../models/Loan.js';
import { protect, allow, readOnlyAuditor } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { nextSeq } from '../utils/seq.js';
import { evaluateEligibility, buildSchedule } from '../utils/emi.js';
import { AUTHORITY_LIMIT } from '../config/policy.js';

const router = Router();
router.use(protect, readOnlyAuditor);

const STAFF = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER', 'CREDIT_MANAGER', 'ACCOUNTS_EXECUTIVE', 'AUDITOR'];

// Workflow: each state -> allowed next states and who may move it.
const FLOW = {
  APPLIED: { to: ['KYC_VERIFIED', 'REJECTED'], roles: ['BRANCH_MANAGER', 'CREDIT_OFFICER', 'HEAD_OFFICE'] },
  KYC_VERIFIED: { to: ['CREDIT_REVIEW', 'REJECTED'], roles: ['CREDIT_OFFICER', 'CREDIT_MANAGER', 'HEAD_OFFICE'] },
  CREDIT_REVIEW: { to: ['FIELD_VERIFICATION', 'REJECTED'], roles: ['CREDIT_OFFICER', 'CREDIT_MANAGER', 'HEAD_OFFICE'] },
  FIELD_VERIFICATION: { to: ['PENDING_APPROVAL', 'REJECTED'], roles: ['CREDIT_OFFICER', 'CREDIT_MANAGER', 'HEAD_OFFICE'] },
  PENDING_APPROVAL: { to: ['APPROVED', 'REJECTED'], roles: ['CREDIT_MANAGER', 'HEAD_OFFICE'], checker: true },
};

// Stateless eligibility/EMI preview used by the application form
router.post(
  '/preview',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const { customerId, vehicle = {}, loan = {} } = req.body;
    const customer = customerId ? await Customer.findById(customerId) : null;
    const eligibility = evaluateEligibility({ customer, vehicle, loan });
    const { schedule } = buildSchedule({ principal: loan.amount, annualRate: loan.rate, months: loan.tenure, method: loan.method });
    res.json({ eligibility, schedule });
  })
);

router.get(
  '/',
  allow(...STAFF, 'DEALER'),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.user.role === 'DEALER') filter.dealer = req.user.dealer;
    if (req.query.q) filter.appNo = new RegExp(req.query.q, 'i');
    const apps = await Application.find(filter)
      .populate('customer', 'name phone customerNo')
      .populate('dealer', 'name code')
      .sort('-createdAt')
      .limit(300);
    res.json(apps);
  })
);

router.post(
  '/',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER', 'DEALER'),
  asyncHandler(async (req, res) => {
    const { customer: customerId, dealer, vehicle, loan, onboarding } = req.body;
    const customer = await Customer.findById(customerId);
    if (!customer) throw new HttpError(404, 'Customer not found');
    if (!customer.consentGiven) throw new HttpError(400, 'Customer consent is required before processing an application');
    if (!loan?.amount || !loan?.rate || !loan?.tenure) throw new HttpError(400, 'Loan amount, rate and tenure are required');

    // Sanitise onboarding: never persist full Aadhaar number
    const safeOnboarding = onboarding ? { ...onboarding } : {};
    if (safeOnboarding.aadhaarNumber) {
      safeOnboarding.aadhaarLast4 = String(safeOnboarding.aadhaarNumber).slice(-4);
      delete safeOnboarding.aadhaarNumber;
    }

    const eligibility = evaluateEligibility({ customer, vehicle: vehicle || {}, loan });
    const app = await Application.create({
      appNo: await nextSeq('application', 'APP'),
      customer: customer._id,
      dealer: req.user.role === 'DEALER' ? req.user.dealer : dealer,
      branch: req.user.branch,
      vehicle,
      loan,
      onboarding: safeOnboarding,
      eligibility,
      createdBy: req.user._id,
      history: [{ from: null, to: 'APPLIED', by: req.user._id, byName: req.user.name, role: req.user.role, remarks: 'Application created' }],
    });
    await audit(req, 'CREATE_APPLICATION', 'Application', app._id, { amount: loan.amount });
    res.status(201).json(app);
  })
);

// Save onboarding data for a draft / existing application
router.patch(
  '/:id/onboarding',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER', 'DEALER'),
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.params.id);
    if (!app) throw new HttpError(404, 'Application not found');
    if (app.status !== 'APPLIED') throw new HttpError(400, 'Only APPLIED applications can be updated');
    const safe = { ...req.body };
    if (safe.aadhaarNumber) { safe.aadhaarLast4 = String(safe.aadhaarNumber).slice(-4); delete safe.aadhaarNumber; }
    Object.assign(app.onboarding, safe);
    await app.save();
    res.json({ ok: true });
  })
);

router.get(
  '/:id',
  allow(...STAFF, 'DEALER'),
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.params.id).populate('customer').populate('dealer');
    if (!app) throw new HttpError(404, 'Application not found');
    if (req.user.role === 'DEALER' && String(app.dealer?._id) !== String(req.user.dealer)) throw new HttpError(403, 'Not your application');
    res.json(app);
  })
);

// Delete application (only APPLIED status)
router.delete(
  '/:id',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE'),
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.params.id);
    if (!app) throw new HttpError(404, 'Application not found');
    if (app.status !== 'APPLIED') throw new HttpError(400, 'Only APPLIED applications can be deleted');
    await app.deleteOne();
    await audit(req, 'DELETE_APPLICATION', 'Application', app._id);
    res.json({ message: 'Application deleted' });
  })
);

// Edit application (only APPLIED status)
router.patch(
  '/:id',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER'),
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.params.id);
    if (!app) throw new HttpError(404, 'Application not found');
    if (app.status !== 'APPLIED') throw new HttpError(400, 'Only APPLIED applications can be edited');
    const { vehicle, loan } = req.body;
    if (vehicle) Object.assign(app.vehicle, vehicle);
    if (loan) {
      if (!loan.amount || !loan.rate || !loan.tenure) throw new HttpError(400, 'Loan amount, rate and tenure are required');
      Object.assign(app.loan, loan);
      const customer = await Customer.findById(app.customer);
      app.eligibility = evaluateEligibility({ customer, vehicle: app.vehicle, loan: app.loan });
    }
    await app.save();
    await audit(req, 'UPDATE_APPLICATION', 'Application', app._id);
    res.json(app);
  })
);

// Field verification report
router.patch(
  '/:id/field-verification',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'CREDIT_OFFICER', 'CREDIT_MANAGER'),
  asyncHandler(async (req, res) => {
    const app = await Application.findById(req.params.id);
    if (!app) throw new HttpError(404, 'Application not found');
    const { residence, workplace, references, remarks } = req.body;
    Object.assign(app.fieldVerification, { residence, workplace, references, remarks, verifiedBy: req.user._id, verifiedAt: new Date() });
    await app.save();
    await audit(req, 'FIELD_VERIFICATION', 'Application', app._id, { residence, workplace, references });
    res.json(app.fieldVerification);
  })
);

// Move through workflow with maker-checker and authority limits
router.post(
  '/:id/transition',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'CREDIT_OFFICER', 'CREDIT_MANAGER'),
  asyncHandler(async (req, res) => {
    const { to, remarks, deviation, conditions } = req.body;
    const app = await Application.findById(req.params.id);
    if (!app) throw new HttpError(404, 'Application not found');
    const step = FLOW[app.status];
    if (!step) throw new HttpError(400, `Application in status ${app.status} cannot be moved`);
    if (!step.to.includes(to)) throw new HttpError(400, `Cannot move from ${app.status} to ${to}`);
    if (req.user.role !== 'SUPER_ADMIN' && !step.roles.includes(req.user.role))
      throw new HttpError(403, `Role ${req.user.role} cannot action ${app.status}`);
    if (to === 'REJECTED' && !remarks) throw new HttpError(400, 'Rejection reason is required');

    if (to === 'APPROVED') {
      if (String(app.createdBy) === String(req.user._id)) throw new HttpError(403, 'Maker-checker: you cannot approve an application you created');
      const limit = AUTHORITY_LIMIT[req.user.role] ?? 0;
      if (app.loan.amount > limit) throw new HttpError(403, `Loan amount exceeds your sanction authority (${limit}). Escalate to Head Office.`);
      if (app.eligibility?.recommendation === 'REFER' && !deviation)
        throw new HttpError(400, 'Eligibility is REFER: approve only with deviation flag and remarks');
      app.approvalConditions = conditions;
    }
    if (to === 'PENDING_APPROVAL') {
      const fv = app.fieldVerification;
      if ([fv.residence, fv.workplace, fv.references].includes('PENDING'))
        throw new HttpError(400, 'Complete field verification (residence, workplace, references) first');
    }
    if (to === 'KYC_VERIFIED') {
      const cust = await Customer.findById(app.customer);
      if (cust.kycStatus !== 'VERIFIED') throw new HttpError(400, 'Customer KYC documents are not fully verified');
    }

    app.history.push({ from: app.status, to, by: req.user._id, byName: req.user.name, role: req.user.role, remarks, deviation: !!deviation });
    app.status = to;
    if (to === 'REJECTED') app.rejectionReason = remarks;
    await app.save();
    await audit(req, 'TRANSITION', 'Application', app._id, { to, remarks });
    res.json(app);
  })
);

// Disbursement -> creates loan account + schedule
router.post(
  '/:id/disburse',
  allow('ACCOUNTS_EXECUTIVE', 'HEAD_OFFICE'),
  asyncHandler(async (req, res) => {
    const { invoiceNo, invoiceAmount, utr, disbursedOn, beneficiaryVerified } = req.body;
    const app = await Application.findById(req.params.id).populate('dealer');
    if (!app) throw new HttpError(404, 'Application not found');
    if (app.status !== 'APPROVED') throw new HttpError(400, 'Only approved applications can be disbursed');
    if (!invoiceNo || !utr) throw new HttpError(400, 'Dealer invoice number and payment reference (UTR) are required');
    if (!beneficiaryVerified) throw new HttpError(400, 'Beneficiary bank account must be verified before disbursement');

    const date = disbursedOn ? new Date(disbursedOn) : new Date();
    const { emi, schedule } = buildSchedule({
      principal: app.loan.amount, annualRate: app.loan.rate, months: app.loan.tenure, method: app.loan.method, startDate: date,
    });
    const v = app.vehicle || {};
    const loan = await Loan.create({
      loanNo: await nextSeq('loan', 'LN'),
      application: app._id,
      customer: app.customer,
      dealer: app.dealer?._id,
      branch: app.branch,
      vehicleSummary: [v.make, v.model, v.variant].filter(Boolean).join(' '),
      regNo: v.regNo,
      principal: app.loan.amount,
      rate: app.loan.rate,
      tenure: app.loan.tenure,
      method: app.loan.method,
      emi,
      disbursedOn: date,
      disbursement: { invoiceNo, invoiceAmount, beneficiaryVerified: true, utr, amount: app.loan.amount - (app.loan.processingFee || 0), by: req.user._id },
      schedule,
      outstandingPrincipal: app.loan.amount,
    });
    app.status = 'DISBURSED';
    app.loanRef = loan._id;
    app.history.push({ from: 'APPROVED', to: 'DISBURSED', by: req.user._id, byName: req.user.name, role: req.user.role, remarks: `UTR ${utr}` });
    await app.save();
    await audit(req, 'DISBURSE', 'Loan', loan._id, { utr, invoiceNo, amount: app.loan.amount });
    res.status(201).json(loan);
  })
);

export default router;
