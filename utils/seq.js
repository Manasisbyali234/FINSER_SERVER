import Counter from '../models/Counter.js';

export async function nextSeq(key, prefix, pad = 6) {
  const c = await Counter.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return prefix ? `${prefix}-${String(c.seq).padStart(pad, '0')}` : String(c.seq).padStart(pad, '0');
}
