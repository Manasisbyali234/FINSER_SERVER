import { Router } from 'express';
import PurchaseInvoice from '../models/PurchaseInvoice.js';
import { protect, allow } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../utils/helpers.js';

const router = Router();
router.use(protect, allow('HEAD_OFFICE', 'BRANCH_MANAGER', 'ACCOUNTS_EXECUTIVE', 'SALES_EXECUTIVE'));

// List
router.get('/', asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.contact) filter.contactName = new RegExp(req.query.contact, 'i');
  if (req.query.status) filter.status = req.query.status;
  if (req.query.from || req.query.to) {
    filter.billDate = {};
    if (req.query.from) filter.billDate.$gte = new Date(req.query.from);
    if (req.query.to) { const t = new Date(req.query.to); t.setHours(23,59,59,999); filter.billDate.$lte = t; }
  }
  const rows = await PurchaseInvoice.find(filter).sort('-billDate').limit(500);
  res.json(rows);
}));

// Single
router.get('/:id', asyncHandler(async (req, res) => {
  const doc = await PurchaseInvoice.findById(req.params.id);
  if (!doc) throw new HttpError(404, 'Invoice not found');
  res.json(doc);
}));

// Create
router.post('/', asyncHandler(async (req, res) => {
  const exists = await PurchaseInvoice.findOne({ invoiceNo: req.body.invoiceNo });
  if (exists) throw new HttpError(409, 'Invoice number already exists');
  const doc = await PurchaseInvoice.create({ ...req.body, createdBy: req.user._id });
  res.status(201).json(doc);
}));

// Update
router.patch('/:id', asyncHandler(async (req, res) => {
  if (req.body.invoiceNo) {
    const exists = await PurchaseInvoice.findOne({ invoiceNo: req.body.invoiceNo, _id: { $ne: req.params.id } });
    if (exists) throw new HttpError(409, 'Invoice number already exists');
  }
  const doc = await PurchaseInvoice.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!doc) throw new HttpError(404, 'Invoice not found');
  res.json(doc);
}));

// Delete
router.delete('/:id', asyncHandler(async (req, res) => {
  const doc = await PurchaseInvoice.findByIdAndDelete(req.params.id);
  if (!doc) throw new HttpError(404, 'Invoice not found');
  res.json({ message: 'Deleted' });
}));

export default router;
