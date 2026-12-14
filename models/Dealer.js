import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    code: { type: String, unique: true },
    name: { type: String, required: true, trim: true },
    ownerName: String,
    contactPerson: String,
    phone: String,
    altPhone: String,
    email: String,
    address: String,
    city: String,
    state: String,
    pinCode: String,
    gstin: { type: String, sparse: true },
    pan: String,
    aadhaar: String,
    branch: String,
    vehicleBrands: [String],
    openingBalance: { type: Number, default: 0 },
    creditLimit: { type: Number, default: 0 },
    registrationDate: Date,
    bank: { holder: String, accountNo: String, ifsc: String, bankName: String },
    commissionPercent: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export default mongoose.model('Dealer', schema);
