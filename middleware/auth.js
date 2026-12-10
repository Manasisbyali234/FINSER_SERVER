import jwt from 'jsonwebtoken';
import User from '../models/User.js';

export const protect = async (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'Not authenticated' });
  try {
    const { id } = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(id).select('-password');
    if (!user || !user.active) throw new Error('inactive');
    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: 'Invalid or expired token' });
  }
};

// Allow listed roles (SUPER_ADMIN always passes). AUDITOR is read-only: blocked from non-GET unless listed.
export const allow = (...roles) => (req, res, next) => {
  const r = req.user.role;
  if (r === 'SUPER_ADMIN' || roles.includes(r)) return next();
  res.status(403).json({ message: `Role ${r} is not permitted to perform this action` });
};

export const readOnlyAuditor = (req, res, next) => {
  if (req.user.role === 'AUDITOR' && req.method !== 'GET') {
    return res.status(403).json({ message: 'Auditor access is read-only' });
  }
  next();
};
