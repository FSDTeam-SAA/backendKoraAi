import axios from "axios";
import httpStatus from "http-status";
import AppError from "../errors/AppError.js";

export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.modify",
];

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_API_URL = "https://gmail.googleapis.com/gmail/v1";

const requireEnv = (name) => {
  const value = process.env[name];
  if (!value) {
    throw new AppError(
      httpStatus.INTERNAL_SERVER_ERROR,
      `${name} environment variable is required`
    );
  }
  return value;
};

export const getGmailRedirectUri = () =>
  process.env.GMAIL_REDIRECT_URI ||
  `${process.env.API_BASE_URL || "http://localhost:5000/api/v1"}/gmail/callback`;

export const buildGmailAuthUrl = (state) => {
  const params = new URLSearchParams({
    client_id: requireEnv("GMAIL_CLIENT_ID"),
    redirect_uri: getGmailRedirectUri(),
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    scope: GMAIL_SCOPES.join(" "),
    state,
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
};

export const exchangeGmailCode = async (code) => {
  try {
    const { data } = await axios.post(
      GOOGLE_TOKEN_URL,
      new URLSearchParams({
        code,
        client_id: requireEnv("GMAIL_CLIENT_ID"),
        client_secret: requireEnv("GMAIL_CLIENT_SECRET"),
        redirect_uri: getGmailRedirectUri(),
        grant_type: "authorization_code",
      }).toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      }
    );

    return {
      ...data,
      expiry_date: Date.now() + Number(data.expires_in || 0) * 1000,
    };
  } catch (error) {
    throw mapGmailError(error, "Unable to exchange Gmail authorization code");
  }
};

export const refreshGmailAccessToken = async (refreshToken) => {
  try {
    const { data } = await axios.post(
      GOOGLE_TOKEN_URL,
      new URLSearchParams({
        client_id: requireEnv("GMAIL_CLIENT_ID"),
        client_secret: requireEnv("GMAIL_CLIENT_SECRET"),
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      }
    );

    return {
      ...data,
      refresh_token: refreshToken,
      expiry_date: Date.now() + Number(data.expires_in || 0) * 1000,
    };
  } catch (error) {
    throw mapGmailError(error, "Gmail refresh token is expired or revoked", {
      reauthRequired: true,
    });
  }
};

export const getGmailProfile = async (accessToken) => {
  try {
    const { data } = await axios.get(`${GMAIL_API_URL}/users/me/profile`, {
      headers: bearer(accessToken),
    });
    return data;
  } catch (error) {
    throw mapGmailError(error, "Unable to read Gmail profile");
  }
};

export const sendGmailEmail = async ({ accessToken, recipient, subject, body }) => {
  const raw = buildRawEmail({ recipient, subject, body });

  try {
    const { data } = await axios.post(
      `${GMAIL_API_URL}/users/me/messages/send`,
      { raw },
      { headers: bearer(accessToken) }
    );
    return data;
  } catch (error) {
    throw mapGmailError(error, "Unable to send Gmail message");
  }
};

export const listGmailInbox = async ({
  accessToken,
  page = 1,
  maxResults = 20,
  pageToken = "",
}) => {
  const normalizedMaxResults = Math.min(Math.max(Number(maxResults) || 20, 1), 100);
  const normalizedPage = Math.max(Number(page) || 1, 1);
  let activePageToken = pageToken || "";
  let response = null;

  try {
    for (let currentPage = 1; currentPage <= normalizedPage; currentPage += 1) {
      const { data } = await axios.get(`${GMAIL_API_URL}/users/me/messages`, {
        headers: bearer(accessToken),
        params: {
          labelIds: "INBOX",
          maxResults: normalizedMaxResults,
          pageToken: activePageToken || undefined,
        },
      });

      response = data;
      activePageToken = data.nextPageToken || "";

      if (currentPage < normalizedPage && !activePageToken) {
        break;
      }
    }

    const messages = await Promise.all(
      (response?.messages || []).map(async (message) => {
        const { data } = await axios.get(
          `${GMAIL_API_URL}/users/me/messages/${message.id}`,
          {
            headers: bearer(accessToken),
            params: {
              format: "metadata",
            },
          }
        );

        const headers = headersToObject(data.payload?.headers);
        return {
          id: data.id,
          threadId: data.threadId,
          snippet: data.snippet || "",
          subject: headers.subject || "",
          from: headers.from || "",
          date: headers.date || "",
        };
      })
    );

    return {
      messages,
      page: normalizedPage,
      maxResults: normalizedMaxResults,
      resultSizeEstimate: response?.resultSizeEstimate || 0,
      nextPageToken: response?.nextPageToken || "",
    };
  } catch (error) {
    throw mapGmailError(error, "Unable to fetch Gmail inbox");
  }
};

export const getGmailMessageDetails = async ({ accessToken, messageId }) => {
  try {
    const { data } = await axios.get(
      `${GMAIL_API_URL}/users/me/messages/${messageId}`,
      {
        headers: bearer(accessToken),
        params: { format: "full" },
      }
    );

    const parsed = parseMessagePayload(data.payload);
    return {
      id: data.id,
      threadId: data.threadId,
      labelIds: data.labelIds || [],
      snippet: data.snippet || "",
      historyId: data.historyId || "",
      internalDate: data.internalDate || "",
      headers: parsed.headers,
      subject: parsed.headers.subject || "",
      from: parsed.headers.from || "",
      to: parsed.headers.to || "",
      date: parsed.headers.date || "",
      body: parsed.body,
      bodyHtml: parsed.bodyHtml,
      parts: parsed.parts,
      attachments: parsed.attachments,
    };
  } catch (error) {
    throw mapGmailError(error, "Unable to fetch Gmail message details");
  }
};

export const trashGmailMessage = async ({ accessToken, messageId }) => {
  try {
    const { data } = await axios.post(
      `${GMAIL_API_URL}/users/me/messages/${messageId}/trash`,
      {},
      { headers: bearer(accessToken) }
    );
    return data;
  } catch (error) {
    throw mapGmailError(error, "Unable to delete Gmail message");
  }
};

export const mapGmailError = (error, fallbackMessage, options = {}) => {
  if (error instanceof AppError) {
    return error;
  }

  const status = error?.response?.status;
  const providerMessage =
    error?.response?.data?.error_description ||
    error?.response?.data?.error?.message ||
    error?.message;

  if (options.reauthRequired || status === 401 || status === 400) {
    return new AppError(
      httpStatus.UNAUTHORIZED,
      `${fallbackMessage}. Please reconnect your Gmail account.`
    );
  }

  if (
    status === 403 &&
    providerMessage?.toLowerCase().includes("insufficient authentication scopes")
  ) {
    return new AppError(
      httpStatus.UNAUTHORIZED,
      `${fallbackMessage}. Please reconnect your Gmail account.`
    );
  }

  if (status === 403 || status === 429) {
    return new AppError(
      httpStatus.TOO_MANY_REQUESTS,
      providerMessage || "Gmail API quota or rate limit exceeded"
    );
  }

  if (status === 404) {
    return new AppError(httpStatus.NOT_FOUND, providerMessage || fallbackMessage);
  }

  return new AppError(
    status || httpStatus.BAD_GATEWAY,
    providerMessage || fallbackMessage
  );
};

const bearer = (accessToken) => ({
  Authorization: `Bearer ${accessToken}`,
  "Content-Type": "application/json",
});

const buildRawEmail = ({ recipient, subject, body }) => {
  const normalizedBody = body || "";
  const contentType = /<\/?[a-z][\s\S]*>/i.test(normalizedBody)
    ? "text/html; charset=UTF-8"
    : "text/plain; charset=UTF-8";

  const message = [
    `To: ${recipient}`,
    `Subject: ${encodeMimeHeader(subject || "")}`,
    "MIME-Version: 1.0",
    `Content-Type: ${contentType}`,
    "",
    normalizedBody,
  ].join("\r\n");

  return Buffer.from(message)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
};

const encodeMimeHeader = (value) => {
  if (/^[\x00-\x7F]*$/.test(value)) {
    return value;
  }

  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
};

const headersToObject = (headers = []) =>
  headers.reduce((acc, header) => {
    acc[String(header.name || "").toLowerCase()] = header.value || "";
    return acc;
  }, {});

const parseMessagePayload = (payload = {}) => {
  const result = {
    headers: headersToObject(payload.headers),
    body: "",
    bodyHtml: "",
    parts: [],
    attachments: [],
  };

  collectPayloadParts(payload, result);

  if (!result.body && result.bodyHtml) {
    result.body = htmlToText(result.bodyHtml);
  }

  return result;
};

const collectPayloadParts = (part = {}, result) => {
  const bodyData = part.body?.data ? decodeBase64Url(part.body.data) : "";
  const mimeType = String(part.mimeType || "").toLowerCase().split(";")[0].trim();

  if (bodyData) {
    if (mimeType === "text/plain") {
      result.body += bodyData;
    } else if (mimeType === "text/html") {
      result.bodyHtml += bodyData;
    } else if (!result.body && !result.bodyHtml && looksLikeHtml(bodyData)) {
      result.bodyHtml += bodyData;
    } else if (!result.body && !result.bodyHtml) {
      result.body += bodyData;
    }
  }

  if (part.partId || part.mimeType) {
    result.parts.push({
      partId: part.partId || "",
      mimeType: part.mimeType || "",
      filename: part.filename || "",
      size: part.body?.size || 0,
    });
  }

  if (part.filename && part.body?.attachmentId) {
    result.attachments.push({
      filename: part.filename,
      mimeType: part.mimeType || "",
      partId: part.partId || "",
      attachmentId: part.body.attachmentId,
      size: part.body.size || 0,
    });
  }

  (part.parts || []).forEach((childPart) => collectPayloadParts(childPart, result));
};

const decodeBase64Url = (value) => {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Buffer.from(normalized, "base64").toString("utf8");
};

const looksLikeHtml = (value = "") => /<\/?[a-z][\s\S]*>/i.test(value);

const htmlToText = (value = "") =>
  value
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+\n/g, "\n")
    .replace(/\n\s+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
