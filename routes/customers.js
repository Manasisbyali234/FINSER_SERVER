import { Router } from 'express';
import Customer from '../models/Customer.js';
import Application from '../models/Application.js';
import Loan from '../models/Loan.js';
import { protect, allow, readOnlyAuditor } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { nextSeq } from '../utils/seq.js';

const router = Router();
router.use(protect, readOnlyAuditor);

const STAFF = ['HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER', 'CREDIT_MANAGER', 'ACCOUNTS_EXECUTIVE', 'COLLECTION_MANAGER', 'FIELD_COLLECTOR', 'RECOVERY_MANAGER', 'AUDITOR'];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get(
  '/',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.q) {
      const re = new RegExp(escapeRe(req.query.q), 'i');
      filter.$or = [{ name: re }, { phone: re }, { pan: re }, { customerNo: re }];
    }
    res.json(await Customer.find(filter).sort('-createdAt').limit(200));
  })
);

router.post(
  '/',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER'),
  asyncHandler(async (req, res) => {
    const body = { ...req.body };
    if (body.aadhaarLast4) body.aadhaarLast4 = String(body.aadhaarLast4).slice(-4);
    if (body.consentGiven) body.consentAt = new Date();
    const prefix = (body.name || 'CUS').replace(/\s+/g, '').slice(0, 3).toUpperCase();
    const c = await Customer.create({ ...body, customerNo: await nextSeq('customer', prefix, 3), createdBy: req.user._id });
    await audit(req, 'CREATE_CUSTOMER', 'Customer', c._id);
    res.status(201).json(c);
  })
);

router.get(
  '/:id',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const c = await Customer.findById(req.params.id);
    if (!c) throw new HttpError(404, 'Customer not found');
    const [applications, loans] = await Promise.all([
      Application.find({ customer: c._id }).select('appNo status loan.amount createdAt'),
      Loan.find({ customer: c._id }).select('loanNo status principal outstandingPrincipal'),
    ]);
    res.json({ customer: c, applications, loans });
  })
);

router.patch(
  '/:id',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER'),
  asyncHandler(async (req, res) => {
    for (const k of ['customerNo', 'kycStatus', 'documents', 'createdBy']) delete req.body[k];
    const c = await Customer.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!c) throw new HttpError(404, 'Customer not found');
    await audit(req, 'UPDATE_CUSTOMER', 'Customer', c._id);
    res.json(c);
  })
);

router.delete(
  '/:id',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER'),
  asyncHandler(async (req, res) => {
    const hasLoan = await Loan.exists({ customer: req.params.id });
    if (hasLoan) throw new HttpError(400, 'Cannot delete customer with existing loans');
    const hasApp = await Application.exists({ customer: req.params.id });
    if (hasApp) throw new HttpError(400, 'Cannot delete customer with existing applications');
    const c = await Customer.findByIdAndDelete(req.params.id);
    if (!c) throw new HttpError(404, 'Customer not found');
    await audit(req, 'DELETE_CUSTOMER', 'Customer', c._id);
    res.json({ message: 'Customer deleted' });
  })
);

// Register a document record (file storage URL comes from private object storage in production)
router.post(
  '/:id/documents',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'SALES_EXECUTIVE', 'CREDIT_OFFICER'),
  asyncHandler(async (req, res) => {
    const c = await Customer.findById(req.params.id);
    if (!c) throw new HttpError(404, 'Customer not found');
    c.documents.push({ type: req.body.type, fileName: req.body.fileName, url: req.body.url, expiresOn: req.body.expiresOn });
    await c.save();
    await audit(req, 'ADD_DOCUMENT', 'Customer', c._id, { type: req.body.type });
    res.status(201).json(c.documents);
  })
);

// KYC verification (maker-checker: verifier is a credit/branch role)
router.patch(
  '/:id/documents/:docId',
  allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'CREDIT_OFFICER', 'CREDIT_MANAGER'),
  asyncHandler(async (req, res) => {
    const c = await Customer.findById(req.params.id);
    if (!c) throw new HttpError(404, 'Customer not found');
    const doc = c.documents.id(req.params.docId);
    if (!doc) throw new HttpError(404, 'Document not found');
    doc.status = req.body.status;
    doc.remarks = req.body.remarks;
    doc.verifiedBy = req.user._id;
    if (c.documents.length && c.documents.every((d) => d.status === 'VERIFIED')) c.kycStatus = 'VERIFIED';
    else if (c.documents.some((d) => d.status === 'REJECTED')) c.kycStatus = 'REJECTED';
    else c.kycStatus = 'PENDING';
    await c.save();
    await audit(req, 'VERIFY_DOCUMENT', 'Customer', c._id, { doc: doc.type, status: doc.status });
    res.json(c.documents);
  })
);

router.post(
  '/:id/followups',
  allow(...STAFF),
  asyncHandler(async (req, res) => {
    const c = await Customer.findByIdAndUpdate(
      req.params.id,
      { $push: { followUps: { note: req.body.note, at: new Date(), by: req.user._id } } },
      { new: true }
    );
    if (!c) throw new HttpError(404, 'Customer not found');
    res.status(201).json(c.followUps);
  })
);

export default router;
