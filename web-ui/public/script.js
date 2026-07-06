document.addEventListener("DOMContentLoaded", () => {
  // DOM Elements
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const fileInfo = document.getElementById("file-info");
  const selectedFileName = document.getElementById("selected-file-name");
  const btnRemoveFile = document.getElementById("btn-remove-file");
  const btnGenerate = document.getElementById("btn-generate");
  const btnReset = document.getElementById("btn-reset");
  const btnErrorRetry = document.getElementById("btn-error-retry");

  const uploadCard = document.getElementById("upload-card");
  const loadingCard = document.getElementById("loading-card");
  const resultCard = document.getElementById("result-card");
  const errorCard = document.getElementById("error-card");

  const step1 = document.getElementById("step-1");
  const step2 = document.getElementById("step-2");
  const step3 = document.getElementById("step-3");

  const svgContainer = document.getElementById("svg-container");
  const panContainer = document.getElementById("pan-container");
  const viewerBody = document.querySelector(".viewer-body");
  const downloadSvg = document.getElementById("download-svg");
  const downloadPng = document.getElementById("download-png");
  const errorText = document.getElementById("error-text");

  // Zoom controls
  const btnZoomIn = document.getElementById("btn-zoom-in");
  const btnZoomOut = document.getElementById("btn-zoom-out");
  const btnZoomReset = document.getElementById("btn-zoom-reset");

  let selectedFile = null;
  let zoomScale = 1;
  let translateX = 0;
  let translateY = 0;
  let isDragging = false;
  let startX = 0;
  let startY = 0;

  // --- File Upload & Drag Event Listeners ---

  // Drag over
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
  });

  // Drag leave
  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("dragover");
  });

  // Drop file
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    
    if (e.dataTransfer.files.length > 0) {
      handleFileSelection(e.dataTransfer.files[0]);
    }
  });

  // Drop zone click (triggers hidden file input)
  dropZone.addEventListener("click", () => {
    fileInput.click();
  });

  // File input change
  fileInput.addEventListener("change", () => {
    if (fileInput.files.length > 0) {
      handleFileSelection(fileInput.files[0]);
    }
  });

  // Remove selected file
  btnRemoveFile.addEventListener("click", (e) => {
    e.stopPropagation();
    clearSelectedFile();
  });

  // Generate Flowchart trigger
  btnGenerate.addEventListener("click", () => {
    if (!selectedFile || btnGenerate.classList.contains("disabled")) return;
    processFile();
  });

  // Reset button trigger
  btnReset.addEventListener("click", () => {
    showCard(uploadCard);
    clearSelectedFile();
  });

  // Error retry trigger
  btnErrorRetry.addEventListener("click", () => {
    showCard(uploadCard);
  });

  // --- Helper Functions ---

  function handleFileSelection(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    if (extension !== "docx") {
      alert("Hanya mendukung file dengan format .docx!");
      return;
    }

    selectedFile = file;
    selectedFileName.textContent = file.name;
    fileInfo.style.display = "flex";
    btnGenerate.classList.remove("disabled");
  }

  function clearSelectedFile() {
    selectedFile = null;
    fileInput.value = "";
    fileInfo.style.display = "none";
    btnGenerate.classList.add("disabled");
  }

  function showCard(cardToShow) {
    [uploadCard, loadingCard, resultCard, errorCard].forEach((card) => {
      card.style.display = "none";
    });
    cardToShow.style.display = "flex";
  }

  // --- Async Processing ---

  async function processFile() {
    showCard(loadingCard);
    resetProgressSteps();
    
    const formData = new FormData();
    formData.append("file", selectedFile);

    try {
      // Step 1: Uploading
      setStepState(step1, "active");
      
      // Simulate transition into Step 2 after upload start
      setTimeout(() => {
        setStepState(step1, "completed");
        setStepState(step2, "active");
      }, 2000);

      // Simulate transition into Step 3
      setTimeout(() => {
        if (step2.classList.contains("active")) {
          setStepState(step2, "completed");
          setStepState(step3, "active");
        }
      }, 15000);

      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.details?.error || errorData.error || "Gagal memproses file.");
      }

      const result = await response.json();
      
      // Complete all steps
      setStepState(step1, "completed");
      setStepState(step2, "completed");
      setStepState(step3, "completed");

      // Load SVG file content
      const svgRes = await fetch(result.svgUrl);
      if (!svgRes.ok) {
        throw new Error("Gagal mengambil gambar SVG flowchart.");
      }
      
      const svgText = await svgRes.text();
      
      // Display Results
      setTimeout(() => {
        svgContainer.innerHTML = svgText;
        downloadSvg.href = result.svgUrl;
        downloadPng.href = result.pngUrl;
        
        // Reset zoom/pan position
        resetZoomAndPan();
        
        showCard(resultCard);
      }, 800);

    } catch (err) {
      console.error(err);
      errorText.textContent = err.message || "Terjadi kesalahan internal pada server.";
      showCard(errorCard);
    }
  }

  function resetProgressSteps() {
    [step1, step2, step3].forEach((step) => {
      step.className = "step";
    });
  }

  function setStepState(stepEl, state) {
    stepEl.className = `step ${state}`;
  }

  // --- Zoom & Pan Logic ---

  function updateTransform() {
    panContainer.style.transform = `translate(${translateX}px, ${translateY}px) scale(${zoomScale})`;
  }

  function resetZoomAndPan() {
    zoomScale = 1;
    translateX = 0;
    translateY = 0;
    updateTransform();
  }

  // Zoom In
  btnZoomIn.addEventListener("click", () => {
    zoomScale = Math.min(zoomScale + 0.15, 3);
    updateTransform();
  });

  // Zoom Out
  btnZoomOut.addEventListener("click", () => {
    zoomScale = Math.max(zoomScale - 0.15, 0.4);
    updateTransform();
  });

  // Reset Zoom
  btnZoomReset.addEventListener("click", () => {
    resetZoomAndPan();
  });

  // Mouse wheel zoom
  viewerBody.addEventListener("wheel", (e) => {
    e.preventDefault();
    const zoomFactor = 0.05;
    if (e.deltaY < 0) {
      zoomScale = Math.min(zoomScale + zoomFactor, 3);
    } else {
      zoomScale = Math.max(zoomScale - zoomFactor, 0.4);
    }
    updateTransform();
  });

  // Drag to pan
  viewerBody.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return; // Only left click
    isDragging = true;
    startX = e.clientX - translateX;
    startY = e.clientY - translateY;
    viewerBody.style.cursor = "grabbing";
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
    translateX = e.clientX - startX;
    translateY = e.clientY - startY;
    updateTransform();
  });

  window.addEventListener("mouseup", () => {
    if (isDragging) {
      isDragging = false;
      viewerBody.style.cursor = "grab";
    }
  });
});
