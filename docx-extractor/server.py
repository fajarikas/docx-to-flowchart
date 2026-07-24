from flask import Flask, request, jsonify
from docx import Document
import tempfile, os

app = Flask(__name__)

@app.route("/extract", methods=["POST"])
def extract():
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400
    
    file = request.files["file"]
    filename = file.filename or ""

    if filename.endswith(".txt"):
        text = file.read().decode("utf-8", errors="ignore")
        return jsonify({"text": text})

    with tempfile.NamedTemporaryFile(suffix=".docx", delete=False) as tmp:
        file.save(tmp.name)
        try:
            doc = Document(tmp.name)
            text = "\n".join([p.text for p in doc.paragraphs if p.text.strip()])
        except Exception:
            with open(tmp.name, 'r', encoding='utf-8', errors='ignore') as f:
                text = f.read()
        finally:
            if os.path.exists(tmp.name):
                os.unlink(tmp.name)
    
    return jsonify({"text": text})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)