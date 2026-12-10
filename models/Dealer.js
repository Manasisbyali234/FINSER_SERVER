import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    code: { type: String, unique: true },
    name: { type: String, required: true, trim: true },
    contactPerson: String,
    phone: String,
    email: String,
    address: String,
    city: String,
    branch: String,
    gstin: String,
    bank: { holder: String, accountNo: String, ifsc: String, bankName: String },
    commissionPercent: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export default mongoose.model('Dealer', schema);
