import mongoose from 'mongoose';
import { APP_STATUS } from '../config/policy.js';

const addressSchema = {
  houseNo: String, street: String, area: String, city: String,
  taluk: String, district: String, state: String, pincode: String,
};

const onboardingSchema = {
  // Personal
  fullName: String,
  fatherOrHusbandName: String,
  dob: Date,
  gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER'] },
  mobile: String,
  alternateMobile: String,
  email: String,
  maritalStatus: { type: String, enum: ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED'] },
  occupation: String,
  annualIncome: Number,
  education: String,
  nationality: { type: String, default: 'Indian' },
  // Aadhaar
  aadhaarLast4: { type: String, maxlength: 4 },
  aadhaarFrontUrl: String,
  aadhaarBackUrl: String,
  aadhaarVerificationStatus: { type: String, enum: ['PENDING', 'VERIFIED', 'FAILED'], default: 'PENDING' },
  // PAN
  panNumber: { type: String, uppercase: true, trim: true },
  panFrontUrl: String,
  panVerificationStatus: { type: String, enum: ['PENDING', 'VERIFIED', 'FAILED'], default: 'PENDING' },
  panNameAsPerCard: String,
  panDob: Date,
  // Photo
  customerPhotoUrl: String,
  // Address
  presentAddress: addressSchema,
  permanentAddress: addressSchema,
  sameAddress: { type: Boolean, default: false },
  // Additional docs
  additionalDocs: [{
    docType: String,
    fileName: String,
    url: String,
  }],
};

const schema = new mongoose.Schema(
  {
    appNo: { type: String, unique: true },
    onboarding: onboardingSchema,
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    dealer: { type: mongoose.Schema.Types.ObjectId, ref: 'Dealer' },
    branch: { type: String, default: 'HEAD_OFFICE' },
    vehicle: {
      category: { type: String, enum: ['SCOOTER', 'MOTORCYCLE', 'ELECTRIC'], default: 'MOTORCYCLE' },
      condition: { type: String, enum: ['NEW', 'USED'], default: 'NEW' },
      make: String,
      model: String,
      variant: String,
      exShowroom: Number,
      insurance: Number,
      rto: Number,
      accessories: Number,
      onRoad: Number,
      valuation: Number, // used vehicles
      manufactureYear: Number,
      chassisNo: String,
      engineNo: String,
      regNo: String,
      dealerInvoiceNo: String,
    },
    loan: {
      amount: { type: Number, required: true },
      downPayment: { type: Number, default: 0 },
      tenure: { type: Number, required: true }, // months
      rate: { type: Number, required: true },   // % p.a.
      method: { type: String, enum: ['REDUCING', 'FLAT'], default: 'REDUCING' },
      processingFee: { type: Number, default: 0 },
    },
    eligibility: {
      emi: Number,
      foir: Number,
      ltv: Number,
      recommendation: String,
      reasons: [String],
    },
    status: { type: String, enum: APP_STATUS, default: 'APPLIED' },
    bureauScore: Number,
    fieldVerification: {
      residence: { type: String, enum: ['PENDING', 'POSITIVE', 'NEGATIVE'], default: 'PENDING' },
      workplace: { type: String, enum: ['PENDING', 'POSITIVE', 'NEGATIVE'], default: 'PENDING' },
      references: { type: String, enum: ['PENDING', 'POSITIVE', 'NEGATIVE'], default: 'PENDING' },
      remarks: String,
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      verifiedAt: Date,
    },
    history: [
      {
        from: String,
        to: String,
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        byName: String,
        role: String,
        remarks: String,
        deviation: Boolean,
        at: { type: Date, default: Date.now },
      },
    ],
    rejectionReason: String,
    approvalConditions: String,
    loanRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Loan' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export default mongoose.model('Application', schema);
