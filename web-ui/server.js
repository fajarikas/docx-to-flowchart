const express = require("express");
const multer = require("multer");
const axios = require("axios");
const FormData = require("form-data");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 8080;

// Setup upload parser (keep in memory to avoid writing to disk in container)
const upload = multer({ storage: multer.memoryStorage() });

// Serve static assets from public folder (vanilla JS, no build step)
app.use(express.static(path.join(__dirname, "public")));

// Serve output files from the shared files directory
// Mount ./files/output to /app/files/output in docker compose
const OUTPUT_DIR = path.join(__dirname, "files", "output");
app.use("/output", express.static(OUTPUT_DIR));

// Proxy endpoint to handle file upload and send to n8n
app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    console.log(`Received file: ${req.file.originalname}`);

    // Create form-data to forward to n8n
    const form = new FormData();
    form.append("file", req.file.buffer, {
      filename: req.file.originalname,
      contentType: req.file.mimetype,
    });

    // Send request to n8n container
    const n8nUrl = "http://n8n:5678/webhook/word-to-flowchart";
    console.log(`Sending file to n8n: ${n8nUrl}`);
    
    const response = await axios.post(n8nUrl, form, {
      headers: { ...form.getHeaders() },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      timeout: 120000, // 2 minute timeout
    });

    // Log full details for debugging
    console.log(`n8n HTTP status: ${response.status}`);
    const rawData = response.data;
    console.log(`n8n response type: ${typeof rawData}, value:`, JSON.stringify(rawData).substring(0, 300));

    // n8n sometimes returns array, sometimes object
    const data = Array.isArray(rawData) ? rawData[0] : rawData;

    if (data && data.status === "success") {
      const pngFilename = path.basename(data.png);
      const svgFilename = path.basename(data.svg);
      const mmdFilename = data.mmd ? path.basename(data.mmd) : `${path.basename(data.svg, ".svg")}.mmd`;
      
      console.log(`Success: png=${pngFilename} svg=${svgFilename} mmd=${mmdFilename}`);
      return res.json({
        status: "success",
        pngUrl: `/output/${pngFilename}`,
        svgUrl: `/output/${svgFilename}`,
        mmdUrl: `/output/${mmdFilename}`,
      });
    }

    // n8n returned empty or unexpected format
    if (!rawData || rawData === "") {
      console.error("n8n returned empty body — workflow likely failed. Check n8n executions at http://localhost:5678");
      return res.status(500).json({
        error: "Workflow gagal — n8n tidak mengembalikan hasil. Kemungkinan Gemini API error atau quota habis. Cek n8n executions di http://localhost:5678",
        details: null,
      });
    }

    return res.status(500).json({ error: "Invalid response from workflow backend", details: data });
  } catch (error) {
    if (error.code === "ECONNABORTED") {
      return res.status(504).json({ error: "Workflow timeout — proses terlalu lama (>2 menit). Coba lagi." });
    }
    console.error("Error processing request:", error.message);
    if (error.response) {
      console.error("n8n error response:", error.response.status, error.response.data);
      return res.status(error.response.status).json({
        error: "Workflow backend returned an error",
        details: error.response.data,
      });
    }
    return res.status(500).json({ error: "Internal server error", message: error.message });
  }
});


// Start the server
app.listen(PORT, () => {
  console.log(`Web UI Server is running on port ${PORT}`);
  console.log(`Serving output files from: ${OUTPUT_DIR}`);
});
