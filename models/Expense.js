import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    expenseNo: { type: String, unique: true },
    category: {
      type: String,
      enum: ['SALARY', 'RENT', 'UTILITIES', 'TRAVEL', 'MARKETING', 'LEGAL', 'MAINTENANCE', 'STATIONERY', 'OTHER'],
      required: true,
    },
    description: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    date: { type: Date, default: Date.now },
    paidBy: String,
    reference: String,
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export default mongoose.model('Expense', schema);
