import { encode } from "./vendor/uqr.js";

const canvas = document.querySelector("canvas");
const status = document.querySelector("p");
try {
  const url = new URL(decodeURIComponent(location.hash.slice(1)));
  if (!/^https?:$/.test(url.protocol)) throw new Error();
  const { size, data } = encode(url.href, { border: 4 });
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  context.fillStyle = "white";
  context.fillRect(0, 0, size, size);
  context.fillStyle = "black";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y][x]) context.fillRect(x, y, 1, 1);
    }
  }
  canvas.setAttribute("aria-label", "QR code for " + url.href);
  canvas.hidden = false;
  status.textContent = url.href;
} catch (error) {
  status.textContent = error instanceof RangeError
    ? "This URL is too long for a QR code."
    : "Couldn’t generate a QR code for this URL.";
}
