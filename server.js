import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import connectDB from './config/db.js';
import authRoutes from './routes/auth.js';
import dealerRoutes from './routes/dealers.js';
import customerRoutes from './routes/customers.js';
import applicationRoutes from './routes/applications.js';
import loanRoutes from './routes/loans.js';
import dashboardRoutes from './routes/dashboard.js';
import reportRoutes from './routes/reports.js';
import expenseRoutes from './routes/expenses.js';
import financeCompanyRoutes from './routes/financeCompanies.js';
import vehicleSaleRoutes from './routes/vehicleSales.js';
import purchaseInvoiceRoutes from './routes/purchaseInvoices.js';

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is not set. Copy .env.example to .env first.');
  if (process.env.NODE_ENV !== 'production') process.exit(1);
}

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json({ limit: '10mb' }));
app.use(morgan('dev'));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/dealers', dealerRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/loans', loanRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/finance-companies', financeCompanyRoutes);
app.use('/api/vehicle-sales', vehicleSaleRoutes);
app.use('/api/purchase-invoices', purchaseInvoiceRoutes);

app.use((req, res) => {
  if (!req.path.startsWith('/api'))
    return res.status(404).json({ message: `No API route for ${req.method} ${req.path}. Frontend runs on :5173` });
  res.status(404).json({ message: 'Route not found' });
});
app.use((err, req, res, next) => {
  if (err.name === 'ValidationError') return res.status(400).json({ message: err.message });
  if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid id' });
  if (err.code === 11000) return res.status(409).json({ message: 'Duplicate value' });
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error' });
});

// Vercel serverless: export app directly (no listen)
let dbConnected = false;
const ensureDB = async () => {
  if (!dbConnected) {
    await connectDB();
    dbConnected = true;
  }
};

// Wrap app to lazily connect DB on first request
const handler = async (req, res) => {
  await ensureDB();
  app(req, res);
};

export default handler;

// Local dev
if (process.env.NODE_ENV !== 'production') {
  const port = process.env.PORT || 5000;
  connectDB()
    .then(() => app.listen(port, () => console.log(`API running on :${port}`)))
    .catch((e) => { console.error('DB connection failed', e.message); process.exit(1); });
}
