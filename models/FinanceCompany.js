import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    code: { type: String, unique: true },
    name: { type: String, required: true, trim: true },
    contactPerson: String,
    phone: String,
    email: String,
    address: String,
    gstin: String,
    pan: String,
    bank: { holder: String, accountNo: String, ifsc: String, bankName: String },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export default mongoose.model('FinanceCompany', schema);
