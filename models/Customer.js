import mongoose from 'mongoose';

const person = {
  name: String,
  phone: String,
  relation: String,
  pan: String,
  address: String,
  monthlyIncome: Number,
};

const docSchema = new mongoose.Schema(
  {
    type: { type: String, required: true }, // PAN, AADHAAR, ADDRESS_PROOF, PHOTO, BANK_STATEMENT, INCOME_PROOF...
    fileName: String,
    url: String,
    status: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING' },
    remarks: String,
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    expiresOn: Date,
  },
  { timestamps: true }
);

const schema = new mongoose.Schema(
  {
    customerNo: { type: String, unique: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    email: String,
    dob: Date,
    pan: { type: String, uppercase: true, trim: true },
    aadhaarLast4: { type: String, maxlength: 4 }, // never store the full Aadhaar number
    address: { line1: String, city: String, state: String, pincode: String },
    employmentType: { type: String, enum: ['SALARIED', 'SELF_EMPLOYED', 'BUSINESS', 'OTHER'], default: 'SALARIED' },
    employer: String,
    monthlyIncome: { type: Number, default: 0 },
    existingObligations: { type: Number, default: 0 },
    bank: { holder: String, accountNo: String, ifsc: String, bankName: String },
    consentGiven: { type: Boolean, default: false },
    consentAt: Date,
    kycStatus: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING' },
    coApplicant: person,
    guarantor: person,
    documents: [docSchema],
    leadSource: { type: String, enum: ['DEALER', 'DSA', 'WALK_IN', 'ONLINE', 'REFERRAL'], default: 'WALK_IN' },
    dsaName: String,
    followUps: [{ note: String, at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }],
    complaints: [
      {
        subject: String,
        description: String,
        status: { type: String, enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED'], default: 'OPEN' },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

schema.index({ name: 'text', phone: 'text', pan: 'text', customerNo: 'text' });

export default mongoose.model('Customer', schema);
