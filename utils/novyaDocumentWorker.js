process.once("message", async workerData => {
 try {
  const buffer = Buffer.from(workerData.buffer);
  let text;
  if (workerData.format === "pdf") {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const info = await parser.getInfo();
      if (info.total > 200) throw new Error("PDFs must have at most 200 pages");
      text = (await parser.getText()).pages.map(page => page.text).join("\n\n");
    } finally { await parser.destroy(); }
  } else {
    const { default: mammoth } = await import("mammoth");
    text = (await mammoth.extractRawText({ buffer })).value;
  }
  if (!text?.trim()) throw new Error("No readable text found. Scanned documents require OCR before import.");
  if (text.length > 200000) throw new Error("Document text must have at most 200000 characters");
  process.send({ text });
 } catch (error) { process.send({ error: error.message }); }
});
