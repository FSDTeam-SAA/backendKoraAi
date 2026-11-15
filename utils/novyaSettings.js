import AppError from "../errors/AppError.js";

const plain = value => value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
/** Objects merge recursively. Arrays are intentional replacements, including []. */
export function mergeSettings(current, patch) {
  if (!plain(patch)) throw new AppError(400, "Settings must be an object");
  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (["__proto__", "prototype", "constructor"].includes(key) || key.startsWith("$") || key.includes(".")) throw new AppError(400, "Invalid settings key");
    if (key === "_id") continue;
    if (plain(value)) next[key] = mergeSettings(plain(current?.[key]) ? current[key] : {}, value);
    else if (Array.isArray(value)) next[key] = value.map(item => plain(item) ? mergeSettings({}, item) : item);
    else next[key] = value;
  }
  return next;
}

export function validateSettings(section, value) {
  const booleans = object => {
    if (!plain(object)) return;
    for (const [key, item] of Object.entries(object)) {
      if (["enabled", "mfaRequired", "loginAlerts", "maintenanceMode", "announcements", "trainOnData", "autoExecuteLowRisk", "fallbackEnabled", "providerLogging", "sensitiveDataEuOnly", "perRequestBudgetEnabled"].includes(key) && typeof item !== "boolean") throw new AppError(400, `${key} must be a boolean`);
      if (plain(item)) booleans(item);
      else if (Array.isArray(item)) item.forEach(booleans);
    }
  };
  booleans(value);
  for (const key of ["retention", "featureFlags", "alertPolicy", "contacts", "modelRoutes", "ipAllowlist"]) {
    if (value[key] !== undefined && !Array.isArray(value[key])) throw new AppError(400, `${key} must be an array`);
  }
  const range = (number, min, max, label) => {
    if (number !== undefined && (typeof number !== "number" || !Number.isFinite(number) || number < min || number > max)) throw new AppError(400, `${label} must be between ${min} and ${max}`);
  };
  if (section === "general") {
    if (!String(value.platformName || "").trim()) throw new AppError(400, "Platform name is required");
    try { new Intl.DateTimeFormat("en", { timeZone: value.timezone }); } catch { throw new AppError(400, "Invalid timezone"); }
    if (!/^[A-Z]{3}$/.test(value.currency)) throw new AppError(400, "Currency must be a three-letter code");
  }
  if (section === "branding") for (const key of ["primaryColor", "accentColor"]) {
    if (!/^#[a-f0-9]{6}$/i.test(value[key])) throw new AppError(400, "Brand colors must use six-digit hex values");
  }
  if (section === "security") {
    range(value.sessionTimeoutMinutes, 1, 10080, "Session timeout");
    range(value.passwordMinLength, 8, 128, "Minimum password length");
    if (!Number.isInteger(value.sessionTimeoutMinutes) || !Number.isInteger(value.passwordMinLength)) throw new AppError(400, "Security limits must be whole numbers");
  }
  if (section === "kora") {
    range(value.monthlyBudgetEur, 0, 100000000, "Monthly budget");
    range(value.policies?.perRequestBudgetEur, 0, 100000, "Per-request budget");
    range(value.dataPolicy?.retainConversationsDays, 0, 36500, "Conversation retention");
  }
  if (section === "data") for (const row of value.retention || []) {
    if (!String(row.kind || "").trim()) throw new AppError(400, "Retention category is required");
    range(row.days, 0, 36500, "Retention days");
    if (!Number.isInteger(row.days)) throw new AppError(400, "Retention days must be a whole number");
  }
  if (section === "advanced") for (const flag of value.featureFlags || []) {
    if (!String(flag.key || "").trim()) throw new AppError(400, "Feature flag key is required");
    range(flag.rolloutPercent, 0, 100, "Rollout percentage");
  }
}
