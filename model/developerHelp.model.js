import { model, oid } from '../utils/novyaModel.js';
export const NvDeveloperHelpRequest = model('NvDeveloperHelpRequest', {
  owner_id: oid('User', { required: true, index: true }),
  title: { type: String, required: true }, category: String, description: String,
  status: { type: String, enum: ['open','in_review','resolved','closed'], default: 'open' },
});
export const NvDeveloperArticleFeedback = model('NvDeveloperArticleFeedback', {
  owner_id: oid('User', { required: true }), article_id: oid('NvArticle', { required: true }), helpful: Boolean,
}, { indexes: [[{ owner_id: 1, article_id: 1 }, { unique: true }]] });
