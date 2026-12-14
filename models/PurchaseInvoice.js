import mongoose from 'mongoose';

const itemSchema = new mongoose.Schema({
  itemName: { type: String, required: true },
  gstPct: { type: Number, default: 0 },
  qty: { type: Number, default: 1 },
  bup: { type: Number, default: 0 },
  tAmt: { type: Number, default: 0 },
  itc: { type: Boolean, default: false },
  dAmt: { type: Number, default: 0 },
  taxableValue: { type: Number, default: 0 },
  igstPct: { type: Number, default: 0 },
  cgstPct: { type: Number, default: 0 },
  sgstPct: { type: Number, default: 0 },
  igstAmt: { type: Number, default: 0 },
  cgstAmt: { type: Number, default: 0 },
  sgstAmt: { type: Number, default: 0 },
  totalGst: { type: Number, default: 0 },
  itcIgst: { type: Number, default: 0 },
  itcCgst: { type: Number, default: 0 },
  itcSgst: { type: Number, default: 0 },
  itcTotal: { type: Number, default: 0 },
}, { _id: false });

const purchaseInvoiceSchema = new mongoose.Schema({
  invoiceNo: { type: String, required: true, unique: true, trim: true },
  billDate: { type: Date, required: true },
  myGst: { type: String, default: '29AGPPH9415D1Z6' },
  contactName: { type: String, required: true },
  contactGst: { type: String, default: '' },
  placeOfSupply: { type: String, default: 'KARNATAKA' },
  rcm: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  items: [itemSchema],
  totalItemAmt: { type: Number, default: 0 },
  totalDiscount: { type: Number, default: 0 },
  totalTaxable: { type: Number, default: 0 },
  totalIgst: { type: Number, default: 0 },
  totalCgst: { type: Number, default: 0 },
  totalSgst: { type: Number, default: 0 },
  totalGst: { type: Number, default: 0 },
  eligibleItc: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 },
  totalPayable: { type: Number, default: 0 },
  status: { type: String, enum: ['DRAFT', 'SAVED'], default: 'SAVED' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

export default mongoose.model('PurchaseInvoice', purchaseInvoiceSchema);
