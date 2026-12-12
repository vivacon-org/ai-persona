const form = document.querySelector("form");
const fileInput = document.querySelector("#image");
const tokenInput = document.querySelector("#token");
const repairButton = document.querySelector("#repair");
const downloadButton = document.querySelector("#download");
const status = document.querySelector("#status");
const preview = document.querySelector("canvas");
const imageCanvas = document.createElement("canvas");
const imageContext = imageCanvas.getContext("2d", { willReadFrequently: true });
const previewContext = preview.getContext("2d");
const coordinates = ["x", "y", "width", "height"].map((id) => document.getElementById(id));

function rectangle() {
  const [x, y, width, height] = coordinates.map((input) => input.valueAsNumber);
  return { x, y, width, height };
}

function showPreview() {
  previewContext.clearRect(0, 0, preview.width, preview.height);
  previewContext.drawImage(imageCanvas, 0, 0);
  const { x, y, width, height } = rectangle();
  previewContext.strokeStyle = "#ff4136";
  previewContext.lineWidth = Math.max(1, imageCanvas.width / 600);
  previewContext.strokeRect(x, y, width, height);
}

for (const input of coordinates) input.addEventListener("input", showPreview);
fileInput.addEventListener("change", async () => {
  repairButton.disabled = true;
  downloadButton.disabled = true;
  preview.hidden = true;
  const file = fileInput.files[0];
  if (!file) return;
  try {
    const image = await createImageBitmap(file);
    imageCanvas.width = preview.width = image.width;
    imageCanvas.height = preview.height = image.height;
    imageContext.drawImage(image, 0, 0);
    image.close();
    showPreview();
    preview.hidden = false;
    repairButton.disabled = false;
    status.textContent = `${preview.width} × ${preview.height} pixels`;
  } catch {
    status.textContent = "Could not open that image.";
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { x, y, width, height } = rectangle();
  if (x + width >= imageCanvas.width || y + height >= imageCanvas.height) {
    status.textContent = "Leave at least one pixel around the selection.";
    return;
  }
  repairButton.disabled = true;
  fileInput.disabled = true;
  status.textContent = "REPAIRING…";
  try {
    const patch = imageContext.getImageData(x - 1, y - 1, width + 2, height + 2);
    const response = await fetch(`/api/repair?width=${patch.width}&height=${patch.height}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenInput.value}`, "Content-Type": "application/octet-stream" },
      body: patch.data,
    });
    if (!response.ok) throw new Error((await response.json()).error);
    patch.data.set(new Uint8Array(await response.arrayBuffer()));
    imageContext.putImageData(patch, x - 1, y - 1);
    showPreview();
    downloadButton.disabled = false;
    status.textContent = "REPAIRED";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    repairButton.disabled = false;
    fileInput.disabled = false;
  }
});

downloadButton.addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = "repaired.png";
  link.href = imageCanvas.toDataURL("image/png");
  link.click();
});
