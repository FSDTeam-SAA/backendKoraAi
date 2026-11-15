# Gmail and Outlook OAuth Email Setup

This backend exposes:

- `POST /api/v1/auth/gmail/init`
- `GET /api/v1/auth/gmail/callback`
- `POST /api/v1/auth/outlook/init`
- `POST /api/v1/send-email`
- `GET /api/v1/inbox?page=1&maxResults=20`
- `GET /api/v1/inbox/:messageId`

The routes use the existing JWT/session authentication middleware. Send the existing bearer token on all protected endpoints.

## Environment Variables

Generate a 32-byte key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Add these values to `.env`:

```env
API_BASE_URL=http://localhost:5000/api/v1
EMAIL_TOKEN_ENCRYPTION_KEY=64_hex_chars_from_command_above
EMAIL_OAUTH_STATE_SECRET=long_random_state_secret

GMAIL_CLIENT_ID=your_google_oauth_client_id
GMAIL_CLIENT_SECRET=your_google_oauth_client_secret
GMAIL_REDIRECT_URI=http://localhost:5000/api/v1/auth/gmail/callback

# Optional. Defaults to the Flutter app deep link after saving tokens.
# Use the test page URL here only when testing OAuth in a browser.
EMAIL_OAUTH_SUCCESS_REDIRECT_URL=koraai://chat/mail

OUTLOOK_CLIENT_ID=your_azure_application_client_id
OUTLOOK_CLIENT_SECRET=your_azure_client_secret
OUTLOOK_TENANT_ID=common
OUTLOOK_REDIRECT_URI=http://localhost:5000/api/v1/auth/outlook/callback
```

## Google Cloud Console

1. Open Google Cloud Console and create/select a project.
2. Go to `APIs & Services` -> `Library`, enable `Gmail API`.
3. Go to `APIs & Services` -> `OAuth consent screen`.
4. Choose the appropriate user type.
5. Add app name, support email, developer contact email.
6. Add scopes:
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/gmail.readonly`
7. Add test users while the app is in testing mode.
8. Go to `APIs & Services` -> `Credentials` -> `Create Credentials` -> `OAuth client ID`.
9. Choose `Web application`.
10. Add authorized redirect URI:
    - Local: `http://localhost:5000/api/v1/auth/gmail/callback`
    - Production: `https://your-api-domain.com/api/v1/auth/gmail/callback`
11. Copy client ID and client secret into `.env`.

OAuth flow:

1. Call `POST /api/v1/auth/gmail/init` with the app JWT.
2. Open the returned `authUrl`.
3. Google redirects to `/api/v1/auth/gmail/callback`.
4. The callback exchanges the code, encrypts tokens, and stores them on the user.

## Microsoft Azure App Registration

Outlook auth URL generation is scaffolded. Complete the Graph API exchange/send/read methods before enabling production Outlook use.

1. Open Azure Portal -> `Microsoft Entra ID` -> `App registrations`.
2. Create a new registration.
3. Supported account types:
   - Use `Accounts in any organizational directory and personal Microsoft accounts` for Outlook.com plus work/school accounts.
4. Add redirect URI:
   - Platform: `Web`
   - Local: `http://localhost:5000/api/v1/auth/outlook/callback`
   - Production: `https://your-api-domain.com/api/v1/auth/outlook/callback`
5. Go to `Certificates & secrets` and create a client secret.
6. Go to `API permissions` -> `Microsoft Graph` -> delegated permissions.
7. Add:
   - `Mail.Send`
   - `Mail.Read`
   - `User.Read`
   - `offline_access`
8. Copy application client ID, client secret, and tenant ID into `.env`.

## Database Schema

This project uses Mongoose. The user model now includes:

```js
emailProviders: [
  {
    provider: "gmail" | "outlook",
    providerEmail: String,
    encryptedTokensJson: String,
    scopes: [String],
    connectedAt: Date,
    updatedAt: Date,
  },
]
```

MongoDB does not need a separate migration for this additive schema change. Existing user documents will simply have no `emailProviders` until they connect Gmail/Outlook.

## Testing With The HTML Page

Run the server:

```bash
npm run dev
```

Open:

```text
http://localhost:5000/public/email-oauth-test.html
```

Paste an existing app JWT, connect Gmail, send an email, list the inbox, and click a message id to fetch details.
