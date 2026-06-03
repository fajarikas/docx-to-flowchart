from flask import Flask, request, jsonify
from docx import Document
import tempfile, os

app = Flask(__name__)

@app.route("/extract", methods=["POST"])
def extract():
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400
    
    file = request.files["file"]
    with tempfile.NamedTemporaryFile(suffix=".docx", delete=False) as tmp:
        file.save(tmp.name)
        doc = Document(tmp.name)
        text = "\n".join([p.text for p in doc.paragraphs if p.text.strip()])
        os.unlink(tmp.name)
    
    return jsonify({"text": text})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)