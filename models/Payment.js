import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    receiptNo: { type: String, unique: true },
    loan: { type: mongoose.Schema.Types.ObjectId, ref: 'Loan', required: true, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    amount: { type: Number, required: true, min: 1 },
    mode: { type: String, enum: ['CASH', 'CHEQUE', 'UPI', 'NACH', 'ENACH', 'BANK_TRANSFER', 'GATEWAY', 'FORECLOSURE'], required: true },
    reference: String,
    date: { type: Date, default: Date.now },
    allocation: { penalty: Number, interest: Number, principal: Number },
    kind: { type: String, enum: ['EMI', 'FORECLOSURE', 'BOUNCE'], default: 'EMI' },
    status: { type: String, enum: ['POSTED', 'BOUNCED', 'REVERSED'], default: 'POSTED' },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: String,
    gstRate: { type: Number, default: 0 },   // % e.g. 18
    gstAmount: { type: Number, default: 0 }, // computed GST on processing/bounce/foreclosure charges
  },
  { timestamps: true }
);

export default mongoose.model('Payment', schema);
