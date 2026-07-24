const express = require("express");
const multer = require("multer");
const axios = require("axios");
const FormData = require("form-data");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 8080;

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

const upload = multer({ storage: multer.memoryStorage() });

app.use(express.static(path.join(__dirname, "public")));

const OUTPUT_DIR = path.join(__dirname, "files", "output");
app.use("/output", express.static(OUTPUT_DIR));

// Proxy endpoint for file upload (.docx)
app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const diagramType = req.body.diagramType || "flowchart";
    console.log(`Received file: ${req.file.originalname}, diagramType: ${diagramType}`);

    const form = new FormData();
    form.append("file", req.file.buffer, {
      filename: req.file.originalname,
      contentType: req.file.mimetype,
    });
    form.append("diagramType", diagramType);

    const n8nUrl = "http://n8n:5678/webhook/word-to-flowchart";
    console.log(`Sending file to n8n: ${n8nUrl}`);
    
    const response = await axios.post(n8nUrl, form, {
      headers: { ...form.getHeaders() },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      timeout: 120000,
    });

    const rawData = response.data;
    const data = Array.isArray(rawData) ? rawData[0] : rawData;

    if (data && data.status === "success") {
      const pngFilename = path.basename(data.png);
      const svgFilename = path.basename(data.svg);
      const mmdFilename = data.mmd ? path.basename(data.mmd) : `${path.basename(data.svg, ".svg")}.mmd`;
      
      return res.json({
        status: "success",
        pngUrl: `/output/${pngFilename}`,
        svgUrl: `/output/${svgFilename}`,
        mmdUrl: `/output/${mmdFilename}`,
      });
    }

    return res.status(500).json({ error: "Invalid response from workflow backend", details: data });
  } catch (error) {
    console.error("Error processing request:", error.message);
    return res.status(500).json({ error: "Internal server error", message: error.message });
  }
});

// Proxy endpoint for direct raw text input
app.post("/api/generate-from-text", async (req, res) => {
  try {
    const text = req.body.text;
    const diagramType = req.body.diagramType || "flowchart";

    if (!text || !text.trim()) {
      return res.status(400).json({ error: "Teks input kosong. Masukkan deskripsi alur atau prosedur." });
    }

    console.log(`Received raw text input (${text.length} chars), diagramType: ${diagramType}`);

    const form = new FormData();
    const textBuffer = Buffer.from(text, 'utf-8');
    form.append("file", textBuffer, {
      filename: "raw_input_prosedur.txt",
      contentType: "text/plain",
    });
    form.append("diagramType", diagramType);

    const n8nUrl = "http://n8n:5678/webhook/word-to-flowchart";
    console.log(`Sending text buffer to n8n: ${n8nUrl}`);

    const response = await axios.post(n8nUrl, form, {
      headers: { ...form.getHeaders() },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      timeout: 120000,
    });

    const rawData = response.data;
    const data = Array.isArray(rawData) ? rawData[0] : rawData;

    if (data && data.status === "success") {
      const pngFilename = path.basename(data.png);
      const svgFilename = path.basename(data.svg);
      const mmdFilename = data.mmd ? path.basename(data.mmd) : `${path.basename(data.svg, ".svg")}.mmd`;

      return res.json({
        status: "success",
        pngUrl: `/output/${pngFilename}`,
        svgUrl: `/output/${svgFilename}`,
        mmdUrl: `/output/${mmdFilename}`,
      });
    }

    return res.status(500).json({ error: "Invalid response from workflow backend", details: data });
  } catch (error) {
    console.error("Error processing text request:", error.message);
    return res.status(500).json({ error: "Internal server error", message: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Web UI Server is running on port ${PORT}`);
  console.log(`Serving output files from: ${OUTPUT_DIR}`);
});
