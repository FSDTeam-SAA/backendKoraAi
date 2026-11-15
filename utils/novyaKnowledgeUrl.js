import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";
import AppError from "../errors/AppError.js";

export function isPublicAddress(address) {
  if (net.isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    const c = Number(address.split(".")[2]);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  // Only globally routable IPv6 unicast; excludes mapped IPv4, loopback and link-local.
  return net.isIP(address) === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !/^2001:(db8|0|10|20):/i.test(address);
}
export function knowledgeUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new AppError(400, "Enter a valid HTTPS URL"); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw new AppError(400, "Use a public HTTPS URL without credentials or a custom port");
  return url;
}
export async function fetchKnowledgeUrl(value) {
  const url = knowledgeUrl(value), hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(hostname) ? [{ address: hostname, family: net.isIP(hostname) }] : await dns.lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) throw new AppError(400, "Knowledge sources must use a public internet address");
  const text = await new Promise((resolve, reject) => {
    const request = https.get(url, { timeout: 10000, headers: { Accept: "text/html,text/plain,application/json", "User-Agent": "NOVYA-Kora-Knowledge/1.0" }, lookup: (_host, options, callback) => options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family) }, response => {
      if (response.statusCode !== 200) { response.resume(); return reject(new AppError(400, "The source must return HTTP 200 without redirects")); }
      if (!/^(text\/(html|plain|markdown|csv)|application\/json)/i.test(response.headers["content-type"] || "")) { response.resume(); return reject(new AppError(400, "URL sources must contain HTML, text, Markdown, CSV, or JSON")); }
      const chunks = []; let size = 0;
      response.on("data", chunk => { size += chunk.length; if (size > 2 * 1024 * 1024) request.destroy(new AppError(400, "URL source exceeds the 2 MB limit")); else chunks.push(chunk); });
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new AppError(408, "URL source timed out")));
    request.on("error", reject);
  });
  const content = String(text).replace(/<(script|style|nav)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  if (!content) throw new AppError(400, "No readable source content found");
  if (content.length > 200000) throw new AppError(400, "URL source exceeds 200000 extracted characters");
  return { content, url: url.href };
}
