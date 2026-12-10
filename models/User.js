import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLES } from '../config/policy.js';

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: String,
    password: { type: String, required: true, minlength: 8, select: true },
    role: { type: String, enum: ROLES, default: 'SALES_EXECUTIVE' },
    branch: { type: String, default: 'HEAD_OFFICE' },
    dealer: { type: mongoose.Schema.Types.ObjectId, ref: 'Dealer' },     // for DEALER role
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' }, // for CUSTOMER role
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

schema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

schema.methods.matchPassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

export default mongoose.model('User', schema);
