import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { extractDocumentText, chunkKnowledgeText } from "../utils/novyaDocumentText.js";

const file = (originalname, buffer) => ({ originalname, buffer });
const makePdf = text => {
  const stream = `BT /F1 12 Tf 40 100 Td (${text}) Tj ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let pdf = "%PDF-1.4\n"; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
};

test("text import rejects unsupported, empty and oversized source content", async () => {
  await assert.rejects(extractDocumentText(file("legacy.doc", Buffer.from("text"))), /Supported formats/);
  await assert.rejects(extractDocumentText(file("empty.txt", Buffer.from("  "))), /Source text/);
  await assert.rejects(extractDocumentText(file("large.txt", Buffer.from("x".repeat(200001)))), /200000/);
  assert.equal(await extractDocumentText(file("policy.md", Buffer.from("Internal policy"))), "Internal policy");
});

test("PDF text is extracted in the bounded parser worker", async () => {
  const text = await extractDocumentText(file("policy.pdf", makePdf("NOVYA policy fixture")));
  assert.match(text, /NOVYA policy fixture/);
});

test("DOCX paragraphs are extracted as plain text", async () => {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>NOVYA employment fixture</w:t></w:r></w:p></w:body></w:document>');
  const text = await extractDocumentText(file("employment.docx", await zip.generateAsync({ type: "nodebuffer" })));
  assert.match(text, /NOVYA employment fixture/);
});

test("blank and corrupt PDFs cannot produce indexed knowledge", async () => {
  await assert.rejects(extractDocumentText(file("blank.pdf", makePdf(""))), /No readable text/);
  await assert.rejects(extractDocumentText(file("corrupt.pdf", Buffer.from("not a PDF"))));
});

test("knowledge chunks stay bounded even for a single large paragraph", () => {
  const text = "x".repeat(5000), chunks = chunkKnowledgeText(text);
  assert.equal(chunks.join(""), text);
  assert.ok(chunks.every(chunk => chunk.length <= 1200));
});
