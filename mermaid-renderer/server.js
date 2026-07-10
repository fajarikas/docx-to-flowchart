const express = require("express");
const { execSync } = require("child_process");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
app.use(express.json({ limit: "10mb" }));

app.post("/render", (req, res) => {
  const { mermaid, filename } = req.body;
  if (!mermaid) {
    return res.status(400).json({ error: "No mermaid code provided" });
  }

  const id = filename || crypto.randomBytes(8).toString("hex");
  const inputPath = `/tmp/${id}.mmd`;
  const configPath = `/tmp/${id}-puppeteer.json`;
  const pngPath = `/data/output/${id}.png`;
  const svgPath = `/data/output/${id}.svg`;
  const mmdPath = `/data/output/${id}.mmd`;

  try {
    fs.mkdirSync("/data/output", { recursive: true });
    fs.writeFileSync(inputPath, mermaid);
    fs.writeFileSync(mmdPath, mermaid);

    fs.writeFileSync(
      configPath,
      JSON.stringify({
        executablePath: "/usr/bin/chromium-browser",
        args: ["--no-sandbox", "--disable-setuid-sandbox"],
      }),
    );

    execSync(`mmdc -p ${configPath} -i ${inputPath} -o ${pngPath} -b white`, {
      timeout: 30000,
      stdio: "pipe",
    });

    execSync(
      `mmdc -p ${configPath} -i ${inputPath} -o ${svgPath} -b transparent`,
      {
        timeout: 30000,
        stdio: "pipe",
      },
    );

    fs.unlinkSync(inputPath);
    fs.unlinkSync(configPath);

    return res.json({
      status: "success",
      png: pngPath,
      svg: svgPath,
      mmd: mmdPath,
    });
  } catch (err) {
    return res.status(500).json({
      error: err.message,
      stdout: err.stdout?.toString(),
      stderr: err.stderr?.toString(),
    });
  }
});

app.listen(3000, () => console.log("Mermaid renderer running on port 3000"));
