import mongoose from 'mongoose';

const installment = new mongoose.Schema(
  {
    no: Number,
    dueDate: Date,
    emi: Number,
    principal: Number,
    interest: Number,
    balance: Number,
    paidPrincipal: { type: Number, default: 0 },
    paidInterest: { type: Number, default: 0 },
    status: { type: String, enum: ['DUE', 'PARTIAL', 'PAID', 'WAIVED'], default: 'DUE' },
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    loanNo: { type: String, unique: true },
    application: { type: mongoose.Schema.Types.ObjectId, ref: 'Application' },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    dealer: { type: mongoose.Schema.Types.ObjectId, ref: 'Dealer' },
    branch: String,
    vehicleSummary: String,
    regNo: String,
    principal: Number,
    rate: Number,
    tenure: Number,
    method: String,
    emi: Number,
    disbursedOn: Date,
    disbursement: {
      invoiceNo: String,
      invoiceAmount: Number,
      beneficiaryVerified: Boolean,
      utr: String,
      amount: Number,
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    },
    schedule: [installment],
    outstandingPrincipal: Number,
    penaltyPaid: { type: Number, default: 0 },
    bounceCharges: { type: Number, default: 0 },
    status: { type: String, enum: ['ACTIVE', 'CLOSED', 'FORECLOSED', 'REPOSSESSED', 'WRITTEN_OFF'], default: 'ACTIVE' },
    closedOn: Date,
    nocIssued: { type: Boolean, default: false },
    collector: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Vehicle / RC tracking
    rc: { rcNumber: String, hypothecationNoted: { type: Boolean, default: false }, insuranceExpiry: Date },
    promises: [{ date: Date, amount: Number, note: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }],
    visits: [{ at: { type: Date, default: Date.now }, note: String, lat: Number, lng: Number, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }],
  },
  { timestamps: true }
);

export default mongoose.model('Loan', schema);
