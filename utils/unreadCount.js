/**
 * Chat.unreadCount is stored as a plain JSON object ({ [userId]: count }) in Postgres.
 * Older code treated it as a Mongoose Map; a Map does not survive JSON storage, so always write objects.
 */
export const unreadOf = (chat) => {
  const value = chat?.unreadCount;
  if (value instanceof Map) return Object.fromEntries(value);
  return value && typeof value === "object" ? { ...value } : {};
};

export const unreadFor = (chat, userId) => Number(unreadOf(chat)[String(userId)] || 0);
