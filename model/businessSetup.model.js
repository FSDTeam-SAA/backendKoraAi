import { model, oid, Mixed } from '../utils/novyaModel.js';
export const BusinessSetup = model('BusinessSetup', {
  owner_id: oid('User', { required: true, unique: true }), revision: { type: Number, default: 1 },
  step: { type: Number, default: 0, min: 0, max: 16 }, sections: { type: Mixed, default: {} }, completedAt: Date,
}, { opts: { minimize: false } });
