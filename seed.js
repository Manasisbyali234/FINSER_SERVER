import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from './models/User.js';
import Dealer from './models/Dealer.js';
import Customer from './models/Customer.js';
import Application from './models/Application.js';
import Loan from './models/Loan.js';
import Payment from './models/Payment.js';
import AuditLog from './models/AuditLog.js';
import Counter from './models/Counter.js';
import { buildSchedule, evaluateEligibility, round } from './utils/emi.js';

await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/two_wheeler_erp');
console.log('Connected to MongoDB. Starting comprehensive seeding...');

// 1. Ensure users exist
const userDefs = [
  ['Super Admin', 'admin@proerp.test', 'SUPER_ADMIN'],
  ['Head Office', 'ho@proerp.test', 'HEAD_OFFICE'],
  ['Sales Exec', 'sales@proerp.test', 'SALES_EXECUTIVE'],
  ['Credit Officer', 'credit@proerp.test', 'CREDIT_OFFICER'],
  ['Credit Manager', 'cm@proerp.test', 'CREDIT_MANAGER'],
  ['Accounts Exec', 'accounts@proerp.test', 'ACCOUNTS_EXECUTIVE'],
  ['Collection Manager', 'collections@proerp.test', 'COLLECTION_MANAGER'],
  ['Field Collector', 'collector@proerp.test', 'FIELD_COLLECTOR'],
  ['Auditor', 'auditor@proerp.test', 'AUDITOR'],
];

const userMap = {};
for (const [name, email, role] of userDefs) {
  let u = await User.findOne({ email });
  if (!u) {
    u = await User.create({ name, email, role, password: 'Password@123', branch: 'HEAD_OFFICE', active: true });
  } else {
    // ensure password matches
    u.password = 'Password@123';
    await u.save();
  }
  userMap[role] = u;
}
console.log('Verified 9 system users with Password@123');

// 2. Clear previous demo operational collections to seed cleanly
await Dealer.deleteMany({});
await Customer.deleteMany({});
await Application.deleteMany({});
await Loan.deleteMany({});
await Payment.deleteMany({});
await AuditLog.deleteMany({});
await Counter.deleteMany({});

// 3. Seed 12 Dealers
const dealersData = [
  { code: 'DLR0001', name: 'Sri Ganesh Motors (Hero)', contactPerson: 'R. Kumar', phone: '9845012301', email: 'ganesh.hero@dealers.test', city: 'Hubballi', commissionPercent: 1.5, bank: { holder: 'Sri Ganesh Motors', accountNo: '001122334401', ifsc: 'HDFC0000001', bankName: 'HDFC Bank' } },
  { code: 'DLR0002', name: 'Apex Honda Wings', contactPerson: 'Sunil Rao', phone: '9845012302', email: 'apex.honda@dealers.test', city: 'Bengaluru', commissionPercent: 1.8, bank: { holder: 'Apex Honda Wings', accountNo: '001122334402', ifsc: 'ICIC0000002', bankName: 'ICICI Bank' } },
  { code: 'DLR0003', name: 'Shanti Bajaj Auto', contactPerson: 'Manish Patil', phone: '9845012303', email: 'shanti.bajaj@dealers.test', city: 'Dharwad', commissionPercent: 1.5, bank: { holder: 'Shanti Bajaj Auto', accountNo: '001122334403', ifsc: 'SBIN0000003', bankName: 'State Bank of India' } },
  { code: 'DLR0004', name: 'Maratha TVS Point', contactPerson: 'Gajanan Shinde', phone: '9845012304', email: 'maratha.tvs@dealers.test', city: 'Belagavi', commissionPercent: 1.6, bank: { holder: 'Maratha TVS Point', accountNo: '001122334404', ifsc: 'KKBK0000004', bankName: 'Kotak Mahindra Bank' } },
  { code: 'DLR0005', name: 'Coastal Royal Enfield Studio', contactPerson: 'Praveen Shenoy', phone: '9845012305', email: 'coastal.re@dealers.test', city: 'Mangaluru', commissionPercent: 2.0, bank: { holder: 'Coastal RE Studio', accountNo: '001122334405', ifsc: 'UTIB0000005', bankName: 'Axis Bank' } },
  { code: 'DLR0006', name: 'Blue Core Yamaha Hub', contactPerson: 'Karthik Gowda', phone: '9845012306', email: 'bluecore.yamaha@dealers.test', city: 'Mysuru', commissionPercent: 1.7, bank: { holder: 'Blue Core Yamaha Hub', accountNo: '001122334406', ifsc: 'CNRB0000006', bankName: 'Canara Bank' } },
  { code: 'DLR0007', name: 'Green Electric Ather Space', contactPerson: 'Deepak Hegde', phone: '9845012307', email: 'green.ather@dealers.test', city: 'Bengaluru', commissionPercent: 2.2, bank: { holder: 'Green Ather Space', accountNo: '001122334407', ifsc: 'HDFC0000007', bankName: 'HDFC Bank' } },
  { code: 'DLR0008', name: 'Future EV Ola Experience', contactPerson: 'Venkatesh Joshi', phone: '9845012308', email: 'future.ola@dealers.test', city: 'Hubballi', commissionPercent: 2.0, bank: { holder: 'Future EV Ola', accountNo: '001122334408', ifsc: 'BARB0000008', bankName: 'Bank of Baroda' } },
  { code: 'DLR0009', name: 'Suzuka Suzuki Two Wheelers', contactPerson: 'Naveen Kamat', phone: '9845012309', email: 'suzuka.suzuki@dealers.test', city: 'Davanagere', commissionPercent: 1.5, bank: { holder: 'Suzuka Suzuki', accountNo: '001122334409', ifsc: 'SBIN0000009', bankName: 'State Bank of India' } },
  { code: 'DLR0010', name: 'Orange KTM Pro Racing', contactPerson: 'Vijay Deshmukh', phone: '9845012310', email: 'orange.ktm@dealers.test', city: 'Bengaluru', commissionPercent: 2.0, bank: { holder: 'Orange KTM Racing', accountNo: '001122334410', ifsc: 'ICIC0000010', bankName: 'ICICI Bank' } },
  { code: 'DLR0011', name: 'Classic Jawa Yezdi Den', contactPerson: 'Sanjay Mutalik', phone: '9845012311', email: 'jawa.den@dealers.test', city: 'Shivamogga', commissionPercent: 1.8, bank: { holder: 'Classic Jawa Den', accountNo: '001122334411', ifsc: 'PUNB0000011', bankName: 'Punjab National Bank' } },
  { code: 'DLR0012', name: 'Chetak EV Hubballi Point', contactPerson: 'Mahesh Angadi', phone: '9845012312', email: 'chetak.hubballi@dealers.test', city: 'Hubballi', commissionPercent: 2.0, bank: { holder: 'Chetak EV Point', accountNo: '001122334412', ifsc: 'HDFC0000012', bankName: 'HDFC Bank' } },
];

const dealers = [];
for (const d of dealersData) {
  dealers.push(await Dealer.create({ ...d, createdBy: userMap.HEAD_OFFICE._id }));
}
console.log(`Seeded ${dealers.length} dealers`);

// 4. Seed 16 Customers
const customersData = [
  { name: 'Rajesh Sharma', phone: '9800000001', email: 'rajesh.sharma@example.com', pan: 'ABCDE1234F', aadhaarLast4: '4512', city: 'Hubballi', employmentType: 'SALARIED', employer: 'Infosys BPM', monthlyIncome: 45000, existingObligations: 4000 },
  { name: 'Priya Patil', phone: '9800000002', email: 'priya.patil@example.com', pan: 'BCDEF2345G', aadhaarLast4: '8821', city: 'Dharwad', employmentType: 'SALARIED', employer: 'KLE Society', monthlyIncome: 52000, existingObligations: 5000 },
  { name: 'Vikram Kulkarni', phone: '9800000003', email: 'vikram.k@example.com', pan: 'CDEFG3456H', aadhaarLast4: '3490', city: 'Hubballi', employmentType: 'BUSINESS', employer: 'Kulkarni Traders', monthlyIncome: 75000, existingObligations: 8000 },
  { name: 'Anita Hegde', phone: '9800000004', email: 'anita.hegde@example.com', pan: 'DEFGH4567I', aadhaarLast4: '9012', city: 'Bengaluru', employmentType: 'SALARIED', employer: 'Wipro Ltd', monthlyIncome: 65000, existingObligations: 6000 },
  { name: 'Suresh Nayak', phone: '9800000005', email: 'suresh.nayak@example.com', pan: 'EFGHI5678J', aadhaarLast4: '6743', city: 'Belagavi', employmentType: 'SELF_EMPLOYED', employer: 'Nayak Electricals', monthlyIncome: 42000, existingObligations: 3000 },
  { name: 'Deepa Deshmukh', phone: '9800000006', email: 'deepa.d@example.com', pan: 'FGHIJ6789K', aadhaarLast4: '2156', city: 'Hubballi', employmentType: 'SALARIED', employer: 'Canara Bank Associate', monthlyIncome: 48000, existingObligations: 4500 },
  { name: 'Mohammed Imran', phone: '9800000007', email: 'imran.m@example.com', pan: 'GHIJK7890L', aadhaarLast4: '5409', city: 'Dharwad', employmentType: 'BUSINESS', employer: 'Imran Auto Spares', monthlyIncome: 58000, existingObligations: 4000 },
  { name: 'Sneha Shetty', phone: '9800000008', email: 'sneha.shetty@example.com', pan: 'HIJKL8901M', aadhaarLast4: '8765', city: 'Mangaluru', employmentType: 'SALARIED', employer: 'TCS Mangaluru', monthlyIncome: 70000, existingObligations: 7000 },
  { name: 'Santosh Goudar', phone: '9800000009', email: 'santosh.g@example.com', pan: 'IJKLM9012N', aadhaarLast4: '1122', city: 'Hubballi', employmentType: 'SALARIED', employer: 'Tata Motors Vendor', monthlyIncome: 38000, existingObligations: 2000 },
  { name: 'Pooja Joshi', phone: '9800000010', email: 'pooja.joshi@example.com', pan: 'JKLMN0123O', aadhaarLast4: '3344', city: 'Mysuru', employmentType: 'SALARIED', employer: 'Apollo BPO', monthlyIncome: 41000, existingObligations: 3500 },
  { name: 'Anand Badiger', phone: '9800000011', email: 'anand.b@example.com', pan: 'KLMNO1234P', aadhaarLast4: '5566', city: 'Hubballi', employmentType: 'SELF_EMPLOYED', employer: 'Furniture Works', monthlyIncome: 36000, existingObligations: 2500 },
  { name: 'Kavita Hiremath', phone: '9800000012', email: 'kavita.h@example.com', pan: 'LMNOP2345Q', aadhaarLast4: '7788', city: 'Belagavi', employmentType: 'SALARIED', employer: 'Govt High School Teacher', monthlyIncome: 55000, existingObligations: 4000 },
  { name: 'Ravi Kurahatti', phone: '9800000013', email: 'ravi.k@example.com', pan: 'MNOPQ3456R', aadhaarLast4: '9900', city: 'Davanagere', employmentType: 'BUSINESS', employer: 'Cotton Trading', monthlyIncome: 85000, existingObligations: 10000 },
  { name: 'Meenakshi Pujar', phone: '9800000014', email: 'meenakshi.p@example.com', pan: 'NOPQR4567S', aadhaarLast4: '2341', city: 'Shivamogga', employmentType: 'SALARIED', employer: 'Sahyadri Hospital', monthlyIncome: 46000, existingObligations: 3000 },
  { name: 'Vinod Kamat', phone: '9800000015', email: 'vinod.kamat@example.com', pan: 'OPQRS5678T', aadhaarLast4: '6789', city: 'Hubballi', employmentType: 'BUSINESS', employer: 'Kamat Provision Stores', monthlyIncome: 62000, existingObligations: 5000 },
  { name: 'Sunita Chawan', phone: '9800000016', email: 'sunita.c@example.com', pan: 'PQRST6789U', aadhaarLast4: '4321', city: 'Bengaluru', employmentType: 'SALARIED', employer: 'Accenture India', monthlyIncome: 92000, existingObligations: 12000 },
];

const customers = [];
for (let i = 0; i < customersData.length; i++) {
  const c = customersData[i];
  const prefix = c.name.replace(/\s+/g, '').slice(0, 3).toUpperCase();
  const pad = String(i + 1).padStart(3, '0');
  const cust = await Customer.create({
    customerNo: `${prefix}-${pad}`,
    name: c.name,
    phone: c.phone,
    email: c.email,
    dob: new Date(1990 + (i % 10), (i * 2) % 12, 10),
    pan: c.pan,
    aadhaarLast4: c.aadhaarLast4,
    address: { line1: `${10 + i}, Station Road, Cross ${i + 1}`, city: c.city, state: 'Karnataka', pincode: '580020' },
    employmentType: c.employmentType,
    employer: c.employer,
    monthlyIncome: c.monthlyIncome,
    existingObligations: c.existingObligations,
    bank: { holder: c.name, accountNo: `9988776655${String(i).padStart(2, '0')}`, ifsc: 'SBIN0040120', bankName: 'State Bank of India' },
    consentGiven: true,
    consentAt: new Date(2026, 0, 15 + i),
    kycStatus: i === 0 ? 'PENDING' : 'VERIFIED',
    leadSource: i % 2 === 0 ? 'DEALER' : 'WALK_IN',
    documents: [
      { type: 'PAN', fileName: `${c.pan}.pdf`, status: 'VERIFIED', verifiedBy: userMap.CREDIT_OFFICER._id },
      { type: 'AADHAAR', fileName: `aadhaar_${c.aadhaarLast4}.pdf`, status: 'VERIFIED', verifiedBy: userMap.CREDIT_OFFICER._id },
      { type: 'BANK_STATEMENT', fileName: 'bank_statement_6m.pdf', status: 'VERIFIED', verifiedBy: userMap.CREDIT_OFFICER._id },
      { type: 'PHOTO', fileName: 'passport_photo.jpg', status: 'VERIFIED', verifiedBy: userMap.CREDIT_OFFICER._id },
    ],
    followUps: [
      { note: 'Customer showed interest in festive offer; eligible for 85% LTV.', at: new Date(2026, 3, 10), by: userMap.SALES_EXECUTIVE._id },
      { note: 'Documents submitted at dealership counter.', at: new Date(2026, 3, 12), by: userMap.SALES_EXECUTIVE._id },
    ],
    createdBy: userMap.SALES_EXECUTIVE._id,
  });
  customers.push(cust);
}
console.log(`Seeded ${customers.length} customers`);

// 5. Seed Applications & Loans
// We'll create:
// - 2 in APPLIED (for Sales Exec & Credit Officer)
// - 2 in KYC_VERIFIED (for Credit Officer)
// - 2 in CREDIT_REVIEW (for Credit Officer / Credit Manager)
// - 2 in FIELD_VERIFICATION (with positive reports)
// - 2 in PENDING_APPROVAL (for Credit Manager to approve)
// - 2 in APPROVED (for Accounts Exec to disburse)
// - 1 in REJECTED (with rejection reason)
// - 12 in DISBURSED (with active/overdue Loans) -> 10+ of which are assigned to collector@proerp.test!

const vehicleConfigs = [
  { make: 'Honda', model: 'Activa 6G', variant: 'Deluxe', category: 'SCOOTER', onRoad: 88000, loanAmt: 70000, tenure: 24, rate: 12.0 },
  { make: 'Hero', model: 'Splendor Plus', variant: 'XTEC', category: 'MOTORCYCLE', onRoad: 82000, loanAmt: 65000, tenure: 24, rate: 11.5 },
  { make: 'TVS', model: 'Jupiter 125', variant: 'Disc', category: 'SCOOTER', onRoad: 96000, loanAmt: 75000, tenure: 30, rate: 12.5 },
  { make: 'Bajaj', model: 'Pulsar 150', variant: 'Twin Disc', category: 'MOTORCYCLE', onRoad: 128000, loanAmt: 100000, tenure: 36, rate: 13.0 },
  { make: 'Royal Enfield', model: 'Classic 350', variant: 'Signals', category: 'MOTORCYCLE', onRoad: 235000, loanAmt: 180000, tenure: 36, rate: 12.5 },
  { make: 'Ather Energy', model: '450X', variant: 'Gen 3 Pro', category: 'ELECTRIC', onRoad: 155000, loanAmt: 120000, tenure: 36, rate: 11.5 },
  { make: 'Yamaha', model: 'MT-15', variant: 'V2 Deluxe', category: 'MOTORCYCLE', onRoad: 195000, loanAmt: 150000, tenure: 36, rate: 13.5 },
  { make: 'Suzuki', model: 'Access 125', variant: 'Special Edition', category: 'SCOOTER', onRoad: 92000, loanAmt: 72000, tenure: 24, rate: 12.0 },
  { make: 'Ola Electric', model: 'S1 Pro', variant: 'Gen 2', category: 'ELECTRIC', onRoad: 145000, loanAmt: 110000, tenure: 30, rate: 12.0 },
  { make: 'KTM', model: 'Duke 200', variant: 'Standard', category: 'MOTORCYCLE', onRoad: 220000, loanAmt: 165000, tenure: 36, rate: 13.5 },
  { make: 'TVS', model: 'Apache RTR 160', variant: '4V Special', category: 'MOTORCYCLE', onRoad: 132000, loanAmt: 105000, tenure: 36, rate: 12.5 },
  { make: 'Bajaj', model: 'Chetak', variant: 'Premium 2024', category: 'ELECTRIC', onRoad: 140000, loanAmt: 110000, tenure: 30, rate: 12.0 },
  { make: 'Hero', model: 'HF Deluxe', variant: 'Self Start', category: 'MOTORCYCLE', onRoad: 72000, loanAmt: 55000, tenure: 18, rate: 12.0 },
  { make: 'Honda', model: 'Shine 125', variant: 'Disc OBD2', category: 'MOTORCYCLE', onRoad: 98000, loanAmt: 78000, tenure: 24, rate: 12.0 },
  { make: 'Royal Enfield', model: 'Hunter 350', variant: 'Dapper', category: 'MOTORCYCLE', onRoad: 185000, loanAmt: 140000, tenure: 36, rate: 13.0 },
  { make: 'Suzuki', model: 'Burgman Street', variant: 'Ride Connect', category: 'SCOOTER', onRoad: 110000, loanAmt: 85000, tenure: 24, rate: 12.5 },
];

const appStatuses = [
  'APPLIED',
  'APPLIED',
  'KYC_VERIFIED',
  'KYC_VERIFIED',
  'CREDIT_REVIEW',
  'CREDIT_REVIEW',
  'FIELD_VERIFICATION',
  'FIELD_VERIFICATION',
  'PENDING_APPROVAL',
  'PENDING_APPROVAL',
  'APPROVED',
  'APPROVED',
  'REJECTED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
  'DISBURSED',
];

const applications = [];
const loans = [];
const payments = [];
const auditEntries = [];

// Helper to push audit log
function logAudit(action, entity, entityId, user, meta = {}) {
  auditEntries.push({
    user: user._id,
    userName: user.name,
    role: user.role,
    action,
    entity,
    entityId: String(entityId),
    meta,
    ip: '127.0.0.1',
    createdAt: new Date(),
  });
}

// Generate applications
for (let i = 0; i < appStatuses.length; i++) {
  const status = appStatuses[i];
  const cust = customers[i % customers.length];
  const dlr = dealers[i % dealers.length];
  const vcfg = vehicleConfigs[i % vehicleConfigs.length];
  const appPad = String(i + 1).padStart(6, '0');
  const appNo = `APP${appPad}`;

  const vehicle = {
    category: vcfg.category,
    condition: 'NEW',
    make: vcfg.make,
    model: vcfg.model,
    variant: vcfg.variant,
    exShowroom: vcfg.onRoad - 12000,
    insurance: 5500,
    rto: 5000,
    accessories: 1500,
    onRoad: vcfg.onRoad,
    manufactureYear: 2026,
    chassisNo: `ME4JC${80 + i}XYP${1000 + i}`,
    engineNo: `JC80E${2000 + i}`,
    regNo: `KA-25-EA-${1000 + i}`,
    dealerInvoiceNo: `INV-2026-${3000 + i}`,
  };

  const loan = {
    amount: vcfg.loanAmt,
    downPayment: vcfg.onRoad - vcfg.loanAmt,
    tenure: vcfg.tenure,
    rate: vcfg.rate,
    method: 'REDUCING',
    processingFee: 1500,
  };

  const eligibility = evaluateEligibility({ customer: cust, vehicle, loan });

  const history = [
    { from: null, to: 'APPLIED', by: userMap.SALES_EXECUTIVE._id, byName: userMap.SALES_EXECUTIVE.name, role: 'SALES_EXECUTIVE', remarks: 'Application initiated from showroom walk-in' },
  ];

  const fieldVerification = {
    residence: 'PENDING',
    workplace: 'PENDING',
    references: 'PENDING',
    remarks: '',
  };

  if (['KYC_VERIFIED', 'CREDIT_REVIEW', 'FIELD_VERIFICATION', 'PENDING_APPROVAL', 'APPROVED', 'DISBURSED'].includes(status)) {
    history.push({ from: 'APPLIED', to: 'KYC_VERIFIED', by: userMap.CREDIT_OFFICER._id, byName: userMap.CREDIT_OFFICER.name, role: 'CREDIT_OFFICER', remarks: 'PAN & Aadhaar verified on portal' });
  }

  if (['CREDIT_REVIEW', 'FIELD_VERIFICATION', 'PENDING_APPROVAL', 'APPROVED', 'DISBURSED'].includes(status)) {
    history.push({ from: 'KYC_VERIFIED', to: 'CREDIT_REVIEW', by: userMap.CREDIT_OFFICER._id, byName: userMap.CREDIT_OFFICER.name, role: 'CREDIT_OFFICER', remarks: 'Bureau score 765; FOIR 38% within limit' });
  }

  if (['FIELD_VERIFICATION', 'PENDING_APPROVAL', 'APPROVED', 'DISBURSED'].includes(status)) {
    fieldVerification.residence = 'POSITIVE';
    fieldVerification.workplace = 'POSITIVE';
    fieldVerification.references = 'POSITIVE';
    fieldVerification.remarks = 'House owned by applicant. Workplace confirmed with HR.';
    fieldVerification.verifiedBy = userMap.CREDIT_OFFICER._id;
    fieldVerification.verifiedAt = new Date(2026, 4, 1);
    history.push({ from: 'CREDIT_REVIEW', to: 'FIELD_VERIFICATION', by: userMap.CREDIT_OFFICER._id, byName: userMap.CREDIT_OFFICER.name, role: 'CREDIT_OFFICER', remarks: 'Field verification completed with positive remarks' });
  }

  if (['PENDING_APPROVAL', 'APPROVED', 'DISBURSED'].includes(status)) {
    history.push({ from: 'FIELD_VERIFICATION', to: 'PENDING_APPROVAL', by: userMap.CREDIT_OFFICER._id, byName: userMap.CREDIT_OFFICER.name, role: 'CREDIT_OFFICER', remarks: 'Recommended for sanction' });
  }

  if (['APPROVED', 'DISBURSED'].includes(status)) {
    history.push({ from: 'PENDING_APPROVAL', to: 'APPROVED', by: userMap.CREDIT_MANAGER._id, byName: userMap.CREDIT_MANAGER.name, role: 'CREDIT_MANAGER', remarks: 'Sanctioned under authority limit ₹2,00,000' });
  }

  if (status === 'REJECTED') {
    history.push({ from: 'APPLIED', to: 'REJECTED', by: userMap.CREDIT_OFFICER._id, byName: userMap.CREDIT_OFFICER.name, role: 'CREDIT_OFFICER', remarks: 'High existing obligations, FOIR exceeds policy limit' });
  }

  const app = await Application.create({
    appNo,
    customer: cust._id,
    dealer: dlr._id,
    branch: 'HEAD_OFFICE',
    vehicle,
    loan,
    eligibility,
    status,
    bureauScore: 740 + (i % 50),
    fieldVerification,
    history,
    rejectionReason: status === 'REJECTED' ? 'High existing obligations, FOIR exceeds policy limit' : undefined,
    approvalConditions: ['APPROVED', 'DISBURSED'].includes(status) ? 'Standard hypothecation note on RC' : undefined,
    createdBy: userMap.SALES_EXECUTIVE._id,
  });

  applications.push(app);
  logAudit('CREATE_APPLICATION', 'Application', app._id, userMap.SALES_EXECUTIVE, { appNo, amount: loan.amount });

  // If status is DISBURSED, generate the corresponding Loan
  if (status === 'DISBURSED') {
    const loanIndex = loans.length;
    const loanPad = String(loanIndex + 1).padStart(6, '0');
    const loanNo = `LN${loanPad}`;

    // Stagger disbursement dates to create diverse DPD buckets:
    // Index 0, 1: CURRENT (0 DPD)
    // Index 2, 3, 4: 1-30 DPD (15-20 days overdue)
    // Index 5, 6, 7: 31-60 DPD (40-50 days overdue)
    // Index 8, 9: 61-90 DPD (70-80 days overdue)
    // Index 10, 11: 90+ DPD (100-110 days overdue - NPA)
    const now = new Date(2026, 10, 26); // current local date: Nov 26, 2026
    let disbursedDate;
    let paidInstallmentsCount = 0;

    if (loanIndex <= 1) {
      // CURRENT: disbursed 2 months ago (Sep 2026), both past installments paid
      disbursedDate = new Date(2026, 8, 20);
      paidInstallmentsCount = 2;
    } else if (loanIndex <= 4) {
      // 1-30 DPD: disbursed 3 months ago (Aug 2026). Installments 1 & 2 paid, Installment 3 due Nov 10 (16 days ago) unpaid.
      disbursedDate = new Date(2026, 7, 10);
      paidInstallmentsCount = 2;
    } else if (loanIndex <= 7) {
      // 31-60 DPD: disbursed 4 months ago (July 2026). Installment 1 & 2 paid, Installment 3 due Oct 12 (45 days ago) unpaid.
      disbursedDate = new Date(2026, 6, 12);
      paidInstallmentsCount = 2;
    } else if (loanIndex <= 9) {
      // 61-90 DPD: disbursed 5 months ago (June 2026). Installments 1 & 2 paid, Installment 3 due Sep 12 (75 days ago) unpaid.
      disbursedDate = new Date(2026, 5, 12);
      paidInstallmentsCount = 2;
    } else {
      // 90+ DPD: disbursed 6 months ago (May 2026). Installments 1 & 2 paid, Installment 3 due Aug 12 (106 days ago) unpaid.
      disbursedDate = new Date(2026, 4, 12);
      paidInstallmentsCount = 2;
    }

    const { emi, schedule } = buildSchedule({
      principal: loan.amount,
      annualRate: loan.rate,
      months: loan.tenure,
      method: loan.method,
      startDate: disbursedDate,
    });

    let totalPrincipalPaid = 0;
    // Mark paid installments
    for (let sIdx = 0; sIdx < schedule.length; sIdx++) {
      if (sIdx < paidInstallmentsCount) {
        schedule[sIdx].status = 'PAID';
        schedule[sIdx].paidPrincipal = schedule[sIdx].principal;
        schedule[sIdx].paidInterest = schedule[sIdx].interest;
        totalPrincipalPaid += schedule[sIdx].principal;
      } else {
        schedule[sIdx].status = 'DUE';
        schedule[sIdx].paidPrincipal = 0;
        schedule[sIdx].paidInterest = 0;
      }
    }

    const outstanding = round(loan.amount - totalPrincipalPaid);

    // Assign at least 10 loans to userMap.FIELD_COLLECTOR so they see 10+ loans in their dashboard!
    const assignedCollector = loanIndex < 11 ? userMap.FIELD_COLLECTOR._id : userMap.COLLECTION_MANAGER._id;

    const loanDoc = await Loan.create({
      loanNo,
      application: app._id,
      customer: cust._id,
      dealer: dlr._id,
      branch: 'HEAD_OFFICE',
      vehicleSummary: `${vehicle.make} ${vehicle.model} ${vehicle.variant}`,
      regNo: vehicle.regNo,
      principal: loan.amount,
      rate: loan.rate,
      tenure: loan.tenure,
      method: loan.method,
      emi,
      disbursedOn: disbursedDate,
      disbursement: {
        invoiceNo: vehicle.dealerInvoiceNo,
        invoiceAmount: vehicle.onRoad,
        beneficiaryVerified: true,
        utr: `HDFCR52026${8000 + loanIndex}`,
        amount: loan.amount - (loan.processingFee || 0),
        by: userMap.ACCOUNTS_EXECUTIVE._id,
      },
      schedule,
      outstandingPrincipal: outstanding,
      collector: assignedCollector,
      rc: {
        rcNumber: vehicle.regNo,
        hypothecationNoted: true,
        insuranceExpiry: new Date(2027, 4, 15),
      },
      promises: [
        { date: new Date(2026, 11, 5), amount: emi, note: 'Customer committed to pay via UPI on salary date', by: userMap.FIELD_COLLECTOR._id },
      ],
      visits: [
        { at: new Date(2026, 10, 20), note: 'Met customer at residence; promised payment next week', lat: 15.3647, lng: 75.1240, by: userMap.FIELD_COLLECTOR._id },
      ],
    });

    loans.push(loanDoc);
    app.loanRef = loanDoc._id;
    await app.save();

    logAudit('DISBURSE', 'Loan', loanDoc._id, userMap.ACCOUNTS_EXECUTIVE, { loanNo, amount: loan.amount });

    // Create payment receipts for the paid installments
    for (let pIdx = 0; pIdx < paidInstallmentsCount; pIdx++) {
      const pInst = schedule[pIdx];
      const rcpPad = String(payments.length + 1).padStart(6, '0');
      const paymentDoc = await Payment.create({
        receiptNo: `RCP${rcpPad}`,
        loan: loanDoc._id,
        customer: cust._id,
        amount: pInst.emi,
        mode: pIdx % 2 === 0 ? 'UPI' : 'NACH',
        reference: `UPI-REF-${10000 + payments.length}`,
        date: pInst.dueDate,
        allocation: { penalty: 0, interest: pInst.interest, principal: pInst.principal },
        kind: 'EMI',
        status: 'POSTED',
        collectedBy: userMap.ACCOUNTS_EXECUTIVE._id,
        note: `EMI installment #${pInst.no} auto-cleared`,
      });
      payments.push(paymentDoc);
      logAudit('POST_PAYMENT', 'Payment', paymentDoc._id, userMap.ACCOUNTS_EXECUTIVE, { receiptNo: paymentDoc.receiptNo, amount: pInst.emi });
    }
  }
}

console.log(`Seeded ${applications.length} applications`);
console.log(`Seeded ${loans.length} loans (${loans.filter(l => String(l.collector) === String(userMap.FIELD_COLLECTOR._id)).length} assigned to Field Collector)`);
console.log(`Seeded ${payments.length} payment receipts`);

// Save audit logs
await AuditLog.insertMany(auditEntries);
console.log(`Seeded ${auditEntries.length} audit logs`);

// Update Counters
await Counter.findOneAndUpdate({ key: 'dealer' }, { seq: dealers.length }, { upsert: true });
await Counter.findOneAndUpdate({ key: 'customer' }, { seq: customers.length }, { upsert: true });
await Counter.findOneAndUpdate({ key: 'application' }, { seq: applications.length }, { upsert: true });
await Counter.findOneAndUpdate({ key: 'loan' }, { seq: loans.length }, { upsert: true });
await Counter.findOneAndUpdate({ key: 'receipt' }, { seq: payments.length }, { upsert: true });

console.log('Seeding completed successfully!');
await mongoose.disconnect();
