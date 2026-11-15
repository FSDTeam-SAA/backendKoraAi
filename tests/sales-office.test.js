import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {
  cleanOfficeContent,
  exportOfficeDocument,
  importOfficeFile,
} from "../utils/salesOffice.js";
test("Office limits and format validation reject oversized or unsupported content", () => {
  assert.throws(
    () => cleanOfficeContent({ cells: Array(1001).fill([]) }, "sheet"),
    /1000 rows/,
  );
  assert.throws(
    () => cleanOfficeContent({ slides: [] }, "presentation"),
    /1-100/,
  );
  const c = cleanOfficeContent(
    {
      text: "Hello",
      format: { fontSize: 1000, fontFamily: "untrusted", align: "invalid" },
    },
    "doc",
  );
  assert.equal(c.format.fontSize, 32);
  assert.equal(c.format.fontFamily, "Arial");
  assert.equal(c.format.align, "left");
});
test("DOCX, XLSX and PPTX exports are real Office containers with the expected content", async () => {
  for (const [kind, content, entry] of [
    ["doc", { text: "Commercial handoff" }, "word/document.xml"],
    [
      "sheet",
      { cells: [["Value"], ["100"], ["=A2*2"]] },
      "xl/worksheets/sheet1.xml",
    ],
    [
      "presentation",
      { slides: [{ title: "NOVYA Sales", body: "Clear next steps" }] },
      "ppt/slides/slide1.xml",
    ],
  ]) {
    const out = await exportOfficeDocument({
      kind,
      title: "Sales document",
      content,
    });
    assert.equal(out.buffer.subarray(0, 2).toString(), "PK");
    const zip = await JSZip.loadAsync(out.buffer);
    assert.ok(zip.file(entry));
    const xml = await zip.file(entry).async("string");
    assert.ok(
      xml.includes(
        kind === "doc"
          ? "Commercial handoff"
          : kind === "sheet"
            ? "A2*2"
            : "NOVYA Sales",
      ),
    );
  }
});
test("Spreadsheet export retains untrusted formula-like text without executable formula markup", async () => {
  const out = await exportOfficeDocument({
    kind: "sheet",
    title: "Test",
    content: { cells: [['=HYPERLINK("https://example.invalid","click")']] },
  });
  const zip = await JSZip.loadAsync(out.buffer),
    xml = await zip.file("xl/worksheets/sheet1.xml").async("string");
  assert.ok(!xml.includes("<f>"));
  assert.ok(zip.file("xl/sharedStrings.xml"));
});
