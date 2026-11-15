import jwt from "jsonwebtoken";
import crypto from "crypto";
import httpStatus from "http-status";
import validator from "validator";
import User from "../model/user.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { encryptJson, decryptJson } from "../utils/tokenEncryption.js";
import {
  GMAIL_SCOPES,
  buildGmailAuthUrl,
  exchangeGmailCode,
  getGmailMessageDetails,
  getGmailProfile,
  listGmailInbox,
  refreshGmailAccessToken,
  sendGmailEmail,
  trashGmailMessage,
} from "../utils/gmail.service.js";
import {
  OUTLOOK_SCOPES,
  buildOutlookAuthUrl,
} from "../utils/outlook.service.js";

const PROVIDERS = {
  GMAIL: "gmail",
  OUTLOOK: "outlook",
};
export async function sendPersonalWorkEmail({userId,recipient,subject,body}){
 if(!validator.isEmail(String(recipient||''))||typeof subject!=='string'||!subject.trim()||typeof body!=='string'||body.length>50000)throw new AppError(400,'Recipient, subject and a message up to 50000 characters are required');
 const {accessToken}=await getAccessTokenForUser({userId,provider:PROVIDERS.GMAIL});
 return sendGmailEmail({accessToken,recipient,subject,body});
}

const DEFAULT_EMAIL_OAUTH_SUCCESS_REDIRECT_URL = "koraai://chat/mail";

const getStateSecret = () =>
  process.env.EMAIL_OAUTH_STATE_SECRET ||
  process.env.JWT_ACCESS_SECRET ||
  process.env.JWT_REFRESH_SECRET;

const getOAuthSuccessRedirectUrl = () =>
  process.env.EMAIL_OAUTH_SUCCESS_REDIRECT_URL ||
  DEFAULT_EMAIL_OAUTH_SUCCESS_REDIRECT_URL;

const createOAuthState = ({ userId, provider }) => {
  const stateSecret = getStateSecret();
  if (!stateSecret) {
    throw new AppError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "EMAIL_OAUTH_STATE_SECRET or JWT secret is required"
    );
  }

  return jwt.sign(
    {
      userId: userId.toString(),
      provider,
      nonce: cryptoRandomString(),
    },
    stateSecret,
    { expiresIn: "10m" }
  );
};

const verifyOAuthState = (state, expectedProvider) => {
  const stateSecret = getStateSecret();
  if (!state || !stateSecret) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid OAuth state");
  }

  try {
    const decoded = jwt.verify(state, stateSecret);
    if (decoded.provider !== expectedProvider || !decoded.userId) {
      throw new Error("OAuth state provider mismatch");
    }
    return decoded;
  } catch (error) {
    throw new AppError(httpStatus.UNAUTHORIZED, "OAuth state is invalid or expired");
  }
};

const cryptoRandomString = () =>
  `${Date.now().toString(36)}-${crypto.randomBytes(16).toString("hex")}`;

export const initGmailOAuth = catchAsync(async (req, res) => {
  const state = createOAuthState({
    userId: req.user._id,
    provider: PROVIDERS.GMAIL,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Gmail OAuth URL generated successfully",
    data: {
      provider: PROVIDERS.GMAIL,
      scopes: GMAIL_SCOPES,
      authUrl: buildGmailAuthUrl(state),
    },
  });
});

export const handleGmailCallback = catchAsync(async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    throw new AppError(httpStatus.BAD_REQUEST, `Gmail OAuth failed: ${error}`);
  }

  if (!code) {
    throw new AppError(httpStatus.BAD_REQUEST, "Missing Gmail authorization code");
  }

  const decodedState = verifyOAuthState(state, PROVIDERS.GMAIL);
  const tokens = await exchangeGmailCode(code);
  const profile = await getGmailProfile(tokens.access_token);

  const user = await User.findById(decodedState.userId).select(
    "+emailProviders.encryptedTokensJson"
  );
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  upsertProviderConnection(user, {
    provider: PROVIDERS.GMAIL,
    providerEmail: profile.emailAddress || "",
    encryptedTokensJson: encryptJson({
      ...tokens,
      provider: PROVIDERS.GMAIL,
      providerEmail: profile.emailAddress || "",
      scopes: GMAIL_SCOPES,
    }),
    scopes: GMAIL_SCOPES,
  });

  await user.save();

  const redirectUrl = new URL(getOAuthSuccessRedirectUrl());
  redirectUrl.searchParams.set("provider", PROVIDERS.GMAIL);
  redirectUrl.searchParams.set("email", profile.emailAddress || "");
  redirectUrl.searchParams.set("redirectId", cryptoRandomString());
  return res.redirect(redirectUrl.toString());
});

export const initOutlookOAuth = catchAsync(async (req, res) => {
  const state = createOAuthState({
    userId: req.user._id,
    provider: PROVIDERS.OUTLOOK,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Outlook OAuth URL generated successfully",
    data: {
      provider: PROVIDERS.OUTLOOK,
      scopes: OUTLOOK_SCOPES,
      authUrl: buildOutlookAuthUrl(state),
    },
  });
});

export const getProviderStatus = catchAsync(async (req, res) => {
  const { provider = PROVIDERS.GMAIL } = req.query;

  if (!Object.values(PROVIDERS).includes(provider)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Unsupported email provider");
  }

  const user = await User.findById(req.user._id).select(
    "emailProviders.provider emailProviders.providerEmail emailProviders.scopes emailProviders.connectedAt emailProviders.updatedAt"
  );

  if (!user) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not found");
  }

  const connection = findProviderConnection(user, provider);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: connection
      ? `${provider} account is connected`
      : `${provider} account is not connected`,
    data: {
      provider,
      connected: Boolean(connection),
      email: connection?.providerEmail || "",
      scopes: connection?.scopes || [],
      connectedAt: connection?.connectedAt || null,
      updatedAt: connection?.updatedAt || null,
    },
  });
});

export const sendProviderEmail = catchAsync(async (req, res) => {
  const { recipient, subject, body, provider = PROVIDERS.GMAIL } = req.body;

  if (!recipient || !validator.isEmail(String(recipient))) {
    throw new AppError(httpStatus.BAD_REQUEST, "A valid recipient email is required");
  }

  if (!subject && !body) {
    throw new AppError(httpStatus.BAD_REQUEST, "Subject or body is required");
  }

  if (provider === PROVIDERS.OUTLOOK) {
    throw new AppError(
      httpStatus.NOT_IMPLEMENTED,
      "Outlook sending is structured for OAuth setup but not implemented yet"
    );
  }

  const { accessToken, providerEmail } = await getAccessTokenForUser({
    userId: req.user._id,
    provider: PROVIDERS.GMAIL,
  });

  const message = await sendGmailEmail({
    accessToken,
    recipient,
    subject,
    body,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Email sent successfully",
    data: {
      provider: PROVIDERS.GMAIL,
      from: providerEmail,
      messageId: message.id,
      threadId: message.threadId,
      labelIds: message.labelIds || [],
    },
  });
});

export const getProviderInbox = catchAsync(async (req, res) => {
  const { page = 1, maxResults = 20, pageToken = "" } = req.query;
  const { accessToken } = await getAccessTokenForUser({
    userId: req.user._id,
    provider: PROVIDERS.GMAIL,
  });

  const inbox = await listGmailInbox({
    accessToken,
    page,
    maxResults,
    pageToken,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Gmail inbox fetched successfully",
    data: inbox,
  });
});

export const getProviderMessageDetails = catchAsync(async (req, res) => {
  const { messageId } = req.params;

  if (!messageId) {
    throw new AppError(httpStatus.BAD_REQUEST, "Message id is required");
  }

  const { accessToken } = await getAccessTokenForUser({
    userId: req.user._id,
    provider: PROVIDERS.GMAIL,
  });

  const message = await getGmailMessageDetails({ accessToken, messageId });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Gmail message fetched successfully",
    data: message,
  });
});

export const deleteProviderMessage = catchAsync(async (req, res) => {
  const { messageId } = req.params;

  if (!messageId) {
    throw new AppError(httpStatus.BAD_REQUEST, "Message id is required");
  }

  const { accessToken } = await getAccessTokenForUser({
    userId: req.user._id,
    provider: PROVIDERS.GMAIL,
  });

  const message = await trashGmailMessage({ accessToken, messageId });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Gmail message deleted successfully",
    data: {
      id: message.id,
      threadId: message.threadId,
      labelIds: message.labelIds || [],
    },
  });
});

const getAccessTokenForUser = async ({ userId, provider }) => {
  const user = await User.findById(userId).select(
    "+emailProviders.encryptedTokensJson"
  );

  if (!user) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not found");
  }

  const connection = findProviderConnection(user, provider);
  if (!connection) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      `Please connect your ${provider} account first`
    );
  }

  let tokens;
  try {
    tokens = decryptJson(connection.encryptedTokensJson);
  } catch (error) {
    throw new AppError(
      httpStatus.INTERNAL_SERVER_ERROR,
      `Stored ${provider} token payload could not be decrypted`
    );
  }

  if (!tokens?.refresh_token && isTokenExpired(tokens)) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      `Please reconnect your ${provider} account`
    );
  }

  if (isTokenExpired(tokens)) {
    const refreshedTokens = await refreshGmailAccessToken(tokens.refresh_token);
    tokens = {
      ...tokens,
      ...refreshedTokens,
      refresh_token: refreshedTokens.refresh_token || tokens.refresh_token,
    };

    connection.encryptedTokensJson = encryptJson(tokens);
    connection.updatedAt = new Date();
    await user.save();
  }

  return {
    accessToken: tokens.access_token,
    providerEmail: connection.providerEmail || tokens.providerEmail || "",
    tokens,
  };
};

const isTokenExpired = (tokens = {}) => {
  if (!tokens.access_token) {
    return true;
  }

  if (!tokens.expiry_date) {
    return false;
  }

  return Number(tokens.expiry_date) <= Date.now() + 60 * 1000;
};

const findProviderConnection = (user, provider) =>
  (user.emailProviders || []).find((connection) => connection.provider === provider);

const upsertProviderConnection = (
  user,
  { provider, providerEmail, encryptedTokensJson, scopes }
) => {
  const existing = findProviderConnection(user, provider);

  if (existing) {
    existing.providerEmail = providerEmail;
    existing.encryptedTokensJson = encryptedTokensJson;
    existing.scopes = scopes;
    existing.updatedAt = new Date();
    return;
  }

  user.emailProviders.push({
    provider,
    providerEmail,
    encryptedTokensJson,
    scopes,
    connectedAt: new Date(),
    updatedAt: new Date(),
  });
};
