import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import AppError from "../errors/AppError.js";

export const documentFormat = file => {
  const name = file.originalname || "";
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.docx$/i.test(name)) return "docx";
  if (/\.(md|txt|csv|json)$/i.test(name)) return "text";
  throw new AppError(400, "Supported formats: PDF, DOCX, TXT, Markdown, CSV and JSON");
};

export const extractDocumentText = async file => {
  const format = documentFormat(file);
  if (!file.buffer?.length || file.buffer.length > 25 * 1024 * 1024) throw new AppError(400, "Choose a nonempty file smaller than 25 MB");
  if (format === "text") {
    const text = file.buffer.toString("utf8");
    if (!text.trim() || text.length > 200000) throw new AppError(400, "Source text must contain 1 to 200000 characters");
    return text;
  }
  return new Promise((resolve, reject) => {
    // PDF native dependencies can crash a Windows worker thread and its entire host.
    // A bounded child process isolates parser failures from the API server.
    const worker = fork(fileURLToPath(new URL("./novyaDocumentWorker.js", import.meta.url)), [], { execArgv: ["--max-old-space-size=128"], serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    let settled = false;
    const finish = (error, text) => {
      if (settled) return;
      settled = true; clearTimeout(timer); worker.kill();
      if (error) reject(new AppError(400, error)); else resolve(text);
    };
    const timer = setTimeout(() => finish("Document parsing timed out. Import a smaller document."), 20000);
    worker.once("message", result => finish(result.error, result.text));
    worker.once("error", error => finish(error.message));
    worker.once("exit", code => { if (!settled) finish(`Document parser stopped before completing (${code})`); });
    worker.send({ format, buffer: file.buffer }, error => { if (error) finish(error.message); });
  });
};

export const chunkKnowledgeText = (text, size = 1200) => {
  const chunks = [];
  for (let offset = 0; offset < text.length; offset += size) {
    const value = text.slice(offset, offset + size).trim();
    if (value) chunks.push(value);
  }
  return chunks;
};
