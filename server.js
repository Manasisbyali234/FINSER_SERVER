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

const app = express();
app.use(helmet());
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map(o => o.trim());
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)),
  credentials: true,
}));
app.options('*', cors());
app.use(express.json({ limit: '10mb' }));
app.use(morgan('dev'));

app.get('/api/health', (req, res) => res.json({ ok: true, url: req.url, path: req.path, method: req.method }));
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
  res.status(404).json({ message: 'Route not found' });
});
app.use((err, req, res, next) => {
  if (err.name === 'ValidationError') return res.status(400).json({ message: err.message });
  if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid id' });
  if (err.code === 11000) return res.status(409).json({ message: 'Duplicate value' });
  console.error(err);
  res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error', _err: err.message });
});

// Vercel: lazy DB connect, export handler
let dbReady = false;
const handler = async (req, res) => {
  try {
    if (!dbReady) {
      await connectDB();
      dbReady = true;
    }
  } catch (e) {
    console.error('DB connect failed', e.message);
    return res.status(503).json({ message: 'Database unavailable', error: e.message });
  }
  app(req, res);
};

export default handler;

// Local dev only
if (!process.env.VERCEL) {
  const port = process.env.PORT || 5000;
  connectDB()
    .then(() => app.listen(port, () => console.log(`API running on :${port}`)))
    .catch((e) => { console.error('DB connection failed', e.message); process.exit(1); });
}
