import httpStatus from "http-status";
import AppError from "../errors/AppError.js";

export const OUTLOOK_SCOPES = ["offline_access", "Mail.Send", "Mail.Read", "User.Read"];

export const getOutlookRedirectUri = () =>
  process.env.OUTLOOK_REDIRECT_URI ||
  `${process.env.API_BASE_URL || "http://localhost:5000/api/v1"}/auth/outlook/callback`;

export const assertOutlookConfigured = () => {
  const missing = [
    "OUTLOOK_CLIENT_ID",
    "OUTLOOK_CLIENT_SECRET",
    "OUTLOOK_TENANT_ID",
  ].filter((key) => !process.env[key]);

  if (missing.length) {
    throw new AppError(
      httpStatus.NOT_IMPLEMENTED,
      `Outlook OAuth is structured but not configured. Missing: ${missing.join(", ")}`
    );
  }
};

export const buildOutlookAuthUrl = (state) => {
  assertOutlookConfigured();

  const tenant = process.env.OUTLOOK_TENANT_ID || "common";
  const params = new URLSearchParams({
    client_id: process.env.OUTLOOK_CLIENT_ID,
    response_type: "code",
    redirect_uri: getOutlookRedirectUri(),
    response_mode: "query",
    scope: OUTLOOK_SCOPES.join(" "),
    state,
    prompt: "consent",
  });

  return `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${params.toString()}`;
};
