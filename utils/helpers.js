import AuditLog from '../models/AuditLog.js';

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function audit(req, action, entity, entityId, meta = {}) {
  try {
    await AuditLog.create({
      user: req.user?._id,
      userName: req.user?.name,
      role: req.user?.role,
      action,
      entity,
      entityId: String(entityId || ''),
      meta,
      ip: req.ip,
    });
  } catch (e) {
    console.error('audit failed', e.message);
  }
}
