import {
  Document,
  Paragraph,
  TextRun,
  Packer,
  HeadingLevel,
  AlignmentType,
} from "docx";
import ExcelJS from "exceljs";
import PptxGenJS from "pptxgenjs";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import AppError from "../errors/AppError.js";
import { extractDocumentText } from "./novyaDocumentText.js";

export function cleanOfficeContent(content, kind) {
  if (!content || typeof content !== "object" || Array.isArray(content))
    throw new AppError(400, "File content must be an object");
  if (kind === "doc")
    return {
      text: String(content.text || "").slice(0, 200000),
      format: {
        fontFamily: ["Arial", "Georgia", "Calibri", "Aptos", "Inter"].includes(
          content.format?.fontFamily,
        )
          ? content.format.fontFamily
          : "Arial",
        fontSize: Math.min(
          32,
          Math.max(10, Number(content.format?.fontSize) || 13),
        ),
        bold: !!content.format?.bold,
        italic: !!content.format?.italic,
        underline: !!content.format?.underline,
        align: ["left", "center", "right"].includes(content.format?.align)
          ? content.format.align
          : "left",
      },
    };
  if (kind === "sheet") {
    if (
      !Array.isArray(content.cells) ||
      content.cells.length > 1000 ||
      content.cells.some((r) => !Array.isArray(r) || r.length > 50)
    )
      throw new AppError(400, "Sheets support up to 1000 rows and 50 columns");
    return {
      cells: content.cells.map((r) =>
        r.map((v) => String(v ?? "").slice(0, 10000)),
      ),
    };
  }
  if (kind === "presentation") {
    if (
      !Array.isArray(content.slides) ||
      !content.slides.length ||
      content.slides.length > 100
    )
      throw new AppError(400, "Presentations support 1-100 slides");
    return {
      slides: content.slides.map((s) => ({
        title: String(s.title || "").slice(0, 500),
        body: String(s.body || "").slice(0, 20000),
      })),
    };
  }
  throw new AppError(400, "Unknown Office file kind");
}
export async function exportOfficeDocument(doc) {
  const c = cleanOfficeContent(doc.content || {}, doc.kind);
  if (doc.kind === "doc") {
    const fmt = c.format,
      alignment = {
        left: AlignmentType.LEFT,
        center: AlignmentType.CENTER,
        right: AlignmentType.RIGHT,
      }[fmt.align];
    const body = [
      new Paragraph({ text: doc.title, heading: HeadingLevel.TITLE }),
      ...c.text
        .split("\n")
        .map(
          (line) =>
            new Paragraph({
              alignment,
              spacing: { after: 180 },
              children: [
                new TextRun({
                  text: line,
                  font: fmt.fontFamily,
                  size: fmt.fontSize * 2,
                  bold: fmt.bold,
                  italics: fmt.italic,
                  ...(fmt.underline ? { underline: {} } : {}),
                }),
              ],
            }),
        ),
    ];
    const out = new Document({
      creator: "NOVYA",
      title: doc.title,
      sections: [{ children: body }],
    });
    return {
      buffer: await Packer.toBuffer(out),
      extension: "docx",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
  }
  if (doc.kind === "sheet") {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "NOVYA";
    const sheet = workbook.addWorksheet("Sheet 1");
    c.cells.forEach((row, i) =>
      row.forEach((value, j) => {
        const cell = sheet.getCell(i + 1, j + 1);
        cell.value =
          value.startsWith("=") &&
          /^=[\dA-Z+*/().,:\s-]+$/i.test(value) &&
          !/[A-Z]{2,}(?![A-Z]*\d)/i.test(value.replace(/SUM/gi, ""))
            ? { formula: value.slice(1) }
            : value;
        if (i === 0) cell.font = { bold: true };
      }),
    );
    sheet.columns.forEach((col) => {
      col.width = 23;
    });
    return {
      buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
      extension: "xlsx",
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }
  const deck = new PptxGenJS();
  deck.layout = "LAYOUT_WIDE";
  deck.author = "NOVYA";
  deck.title = doc.title;
  deck.subject = "NOVYA Sales";
  for (const item of c.slides) {
    const slide = deck.addSlide();
    slide.background = { color: "0B111B" };
    slide.addText("NOVYA", {
      x: 0.65,
      y: 0.4,
      w: 3,
      h: 0.35,
      fontFace: "Arial",
      fontSize: 13,
      color: "A6B5D0",
      charSpacing: 5,
    });
    slide.addText(item.title, {
      x: 0.8,
      y: 2,
      w: 11.7,
      h: 1.2,
      fontFace: "Arial",
      fontSize: 36,
      bold: true,
      color: "F0F2FA",
      breakLine: false,
      fit: "shrink",
    });
    slide.addText(item.body, {
      x: 0.85,
      y: 3.45,
      w: 11.3,
      h: 2.1,
      fontFace: "Arial",
      fontSize: 19,
      color: "BAC5DB",
      breakLine: false,
      fit: "shrink",
    });
  }
  return {
    buffer: Buffer.from(await deck.write({ outputType: "nodebuffer" })),
    extension: "pptx",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  };
}
export async function importOfficeFile(file) {
  if (!/\.(xlsx|pptx)$/i.test(file.originalname || ""))
    return { kind: "doc", content: { text: await extractDocumentText(file) } };
  if (!file.buffer?.length || file.buffer.length > 10 * 1024 * 1024)
    throw new AppError(400, "Office imports must be smaller than 10 MB");
  return new Promise((resolve, reject) => {
    const worker = fork(
      fileURLToPath(new URL("./salesOfficeWorker.js", import.meta.url)),
      [],
      {
        execArgv: ["--max-old-space-size=192"],
        serialization: "advanced",
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        windowsHide: true,
      },
    );
    let done = false;
    const finish = (error, result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.kill();
      error ? reject(new AppError(400, error)) : resolve(result);
    };
    const timer = setTimeout(
      () => finish("Office import timed out; use a smaller file"),
      20000,
    );
    worker.once("message", (r) => finish(r.error, r.result));
    worker.once("error", (e) => finish(e.message));
    worker.once("exit", () => {
      if (!done) finish("Office parser stopped before completing");
    });
    worker.send({
      kind: /\.xlsx$/i.test(file.originalname) ? "sheet" : "presentation",
      buffer: file.buffer,
    });
  });
}
