import ExcelJS from "exceljs";
import JSZip from "jszip";
process.once("message", async (data) => {
  try {
    if (data.kind === "sheet") {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(Buffer.from(data.buffer));
      const sheet = workbook.worksheets[0];
      if (!sheet || sheet.rowCount > 1000 || sheet.columnCount > 50)
        throw new Error("Use a sheet with at most 1000 rows and 50 columns");
      const cells = [];
      for (let r = 1; r <= Math.max(14, sheet.rowCount); r++) {
        const row = [];
        for (let c = 1; c <= Math.max(6, sheet.columnCount); c++) {
          const cell = sheet.getCell(r, c);
          row.push(cell.formula ? "=" + cell.formula : String(cell.text || ""));
        }
        cells.push(row);
      }
      process.send({ result: { kind: "sheet", content: { cells } } });
    } else {
      const zip = await JSZip.loadAsync(Buffer.from(data.buffer));
      const names = Object.keys(zip.files)
        .filter((s) => /^ppt\/slides\/slide\d+\.xml$/.test(s))
        .sort(
          (a, b) =>
            Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]),
        );
      if (!names.length || names.length > 100)
        throw new Error("Use a presentation with 1-100 slides");
      const slides = [];
      for (const name of names) {
        const xml = await zip.file(name).async("string");
        if (xml.length > 1000000) throw new Error("Slide is too large");
        const parts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) =>
          m[1]
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&amp;/g, "&")
            .replace(/&quot;/g, '"'),
        );
        slides.push({
          title: parts.shift() || "Untitled slide",
          body: parts.join("\n"),
        });
      }
      process.send({ result: { kind: "presentation", content: { slides } } });
    }
  } catch (e) {
    process.send({ error: e.message });
  }
});
