import "dotenv/config";
import mongoose from "mongoose";
import { provisionSalesPartner } from "../utils/provisionSalesPartner.js";
// Credentials are read from hidden stdin, never command-line arguments or a file.
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8");
process.stdout.write(
  "Ready for Sales Partner provisioning JSON on hidden stdin.\n",
);
let buffer = "";
process.stdin.on("data", async (part) => {
  buffer += part;
  if (!buffer.includes("\n") && !buffer.includes("\r")) return;
  process.stdin.pause();
  try {
    const input = JSON.parse(buffer.trim());
    buffer = "";
    await mongoose.connect(process.env.MONGO_DB_URL, {
      serverSelectionTimeoutMS: 15000,
    });
    const result = await provisionSalesPartner(input, {
      apply: process.argv.includes("--apply"),
    });
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(
      JSON.stringify({
        error: error.message.replace(
          /mongodb(?:\+srv)?:\/\/\S+/gi,
          "[redacted database URL]",
        ),
      }),
    );
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    process.exit(process.exitCode || 0);
  }
});
