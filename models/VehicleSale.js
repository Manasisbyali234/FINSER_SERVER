import mongoose from 'mongoose';

const financePaymentSchema = new mongoose.Schema(
  {
    txnId: { type: String, unique: true },
    paymentDate: { type: Date, required: true },
    amount: { type: Number, required: true },
    mode: { type: String, enum: ['NEFT', 'RTGS', 'IMPS', 'CHEQUE', 'OTHER'], default: 'NEFT' },
    reference: String,
    bankName: String,
    remarks: String,
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

const schema = new mongoose.Schema(
  {
    saleNo: { type: String, unique: true },

    // Dealer
    dealer: { type: mongoose.Schema.Types.ObjectId, ref: 'Dealer', required: true },

    // Customer
    customerName: { type: String, required: true },
    customerPhone: String,
    customerAddress: String,
    customerPan: String,
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },

    // Vehicle
    vehicleType: { type: String, enum: ['SCOOTER', 'BIKE', 'CAR', 'OTHER'], default: 'BIKE' },
    brand: String,
    model: String,
    variant: String,
    colour: String,
    regNo: String,
    chassisNo: String,
    engineNo: String,

    // Invoice
    invoiceNo: { type: String },
    invoiceDate: { type: Date, required: true },
    vehiclePrice: { type: Number, required: true, default: 0 },
    gstAmount: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    totalInvoiceAmount: { type: Number, required: true },

    // Payment
    downPayment: { type: Number, default: 0 },

    // Finance
    financeCompany: { type: mongoose.Schema.Types.ObjectId, ref: 'FinanceCompany' },
    financeAppNo: String,
    loanAccountNo: String,
    financeApprovedAmount: { type: Number, default: 0 },
    expectedFinanceAmount: { type: Number, default: 0 },

    // Finance payments (multiple partial payments)
    financePayments: [financePaymentSchema],

    // Computed (updated on each payment)
    financeReceivedTotal: { type: Number, default: 0 },

    // Status
    status: {
      type: String,
      enum: ['PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'],
      default: 'PENDING',
    },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// Virtual: finance pending
schema.virtual('financePending').get(function () {
  return Math.max(0, (this.financeApprovedAmount || 0) - (this.financeReceivedTotal || 0));
});

// Virtual: total received
schema.virtual('totalReceived').get(function () {
  return (this.downPayment || 0) + (this.financeReceivedTotal || 0);
});

// Virtual: total outstanding
schema.virtual('totalOutstanding').get(function () {
  return Math.max(0, (this.totalInvoiceAmount || 0) - this.totalReceived);
});

schema.set('toJSON', { virtuals: true });
schema.set('toObject', { virtuals: true });

export default mongoose.model('VehicleSale', schema);
