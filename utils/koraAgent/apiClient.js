// HTTP helper for Kora agent tools.
// Tools call this backend's own REST API *as the logged-in user* (their bearer
// token is forwarded), so every route's existing auth/role/tenant checks apply
// exactly as they do for the dashboards. Port of KoraAI/api_client.py.
import axios from "axios";

const baseUrl = () =>
  (process.env.KORA_AGENT_API_BASE || `http://127.0.0.1:${process.env.PORT || 5000}/api/v1`).replace(/\/$/, "");

const describe = (data) => {
  if (data == null) return "";
  if (typeof data === "string") return data.slice(0, 300);
  return data.message || JSON.stringify(data).slice(0, 300);
};

/**
 * Returns the parsed JSON body on success, or `{ error: "..." }` on failure —
 * same contract as the Python helper so tool code can check `res.error`.
 */
async function request(method, path, token, { params, body, timeout = 30000, retries = 2 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await axios({
        method,
        url: `${baseUrl()}${path}`,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        params,
        data: body,
        timeout,
        validateStatus: () => true,
      });
      if (res.status >= 400) {
        console.warn(`[KORA AGENT API] ${method} ${path} → ${res.status}`);
        return { error: `HTTP ${res.status} — ${describe(res.data)}` };
      }
      return res.data ?? {};
    } catch (err) {
      const timedOut = err.code === "ECONNABORTED" || err.code === "ETIMEDOUT";
      if (timedOut && attempt < retries) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      return { error: timedOut ? "Request timed out. Backend may be slow — try again." : err.message };
    }
  }
  return { error: "Request failed" };
}

export const makeApi = (token) => ({
  get: (path, params) => request("GET", path, token, { params }),
  post: (path, body = {}) => request("POST", path, token, { body }),
  put: (path, body = {}) => request("PUT", path, token, { body }),
  patch: (path, body = {}) => request("PATCH", path, token, { body }),
  del: (path) => request("DELETE", path, token),
});
