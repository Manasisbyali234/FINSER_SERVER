import { Router } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { protect, allow } from '../middleware/auth.js';
import { asyncHandler, HttpError, audit } from '../utils/helpers.js';
import { ROLES } from '../config/policy.js';

const router = Router();

const sign = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES || '12h' });

const publicUser = (u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role, branch: u.branch, active: u.active });

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) throw new HttpError(400, 'Email and password required');
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user || !user.active || !(await user.matchPassword(password)))
      throw new HttpError(401, 'Invalid credentials');
    req.user = user;
    await audit(req, 'LOGIN', 'User', user._id);
    res.json({ token: sign(user), user: publicUser(user) });
  })
);

router.get('/me', protect, (req, res) => res.json({ user: publicUser(req.user) }));

// ---- User administration (Super Admin / Head Office) ----
router.get(
  '/users',
  protect,
  allow('HEAD_OFFICE'),
  asyncHandler(async (req, res) => {
    const users = await User.find().select('-password').sort('-createdAt');
    res.json(users);
  })
);

router.post(
  '/users',
  protect,
  allow('HEAD_OFFICE'),
  asyncHandler(async (req, res) => {
    const { name, email, password, role, branch, phone } = req.body;
    if (!ROLES.includes(role)) throw new HttpError(400, 'Invalid role');
    if (role === 'SUPER_ADMIN' && req.user.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Only Super Admin can create Super Admins');
    if (await User.findOne({ email: email?.toLowerCase() })) throw new HttpError(409, 'Email already in use');
    const user = await User.create({ name, email, password, role, branch, phone });
    await audit(req, 'CREATE_USER', 'User', user._id, { role });
    res.status(201).json(publicUser(user));
  })
);

router.patch(
  '/users/:id',
  protect,
  allow('HEAD_OFFICE'),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.params.id);
    if (!user) throw new HttpError(404, 'User not found');
    for (const k of ['name', 'phone', 'branch', 'role', 'active']) if (req.body[k] !== undefined) user[k] = req.body[k];
    if (req.body.password) user.password = req.body.password;
    await user.save();
    await audit(req, 'UPDATE_USER', 'User', user._id, { fields: Object.keys(req.body) });
    res.json(publicUser(user));
  })
);

router.delete(
  '/users/:id',
  protect,
  allow('HEAD_OFFICE'),
  asyncHandler(async (req, res) => {
    if (String(req.params.id) === String(req.user._id)) throw new HttpError(400, 'Cannot delete your own account');
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) throw new HttpError(404, 'User not found');
    await audit(req, 'DELETE_USER', 'User', user._id);
    res.json({ message: 'User deleted' });
  })
);

export default router;
