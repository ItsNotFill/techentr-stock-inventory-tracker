"use client";

import type { Worker } from "tesseract.js";
import { MAX_RECEIPT_PHOTO_BYTES } from "@/lib/validation/receipts";
import { OCR_PARAMETERS } from "./ocr-settings";

/**
 * Reads an end-of-day report photo in the browser (DECISIONS.md 110).
 * The photo is shrunk and turned grey with stronger contrast, which helps
 * Tesseract and keeps the upload small. Tesseract.js and its English data
 * are loaded on first use (from its CDN), so other screens do not pay for it.
 */

/** The longer side of the prepared photo. Enough for 80 mm receipt text, small enough to upload quickly. */
const MAX_SIDE = 2000;

export type PreparedPhoto = {
  /** Grey, contrast-stretched JPEG: shown beside the lines and uploaded on confirm. */
  blob: Blob;
  /** An object URL of `blob` for an <img>. Revoke it when the photo is replaced. */
  url: string;
  width: number;
  height: number;
};

export type OcrProgress = { stage: "loading" | "reading"; progress: number };

async function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The photo could not be prepared."))), "image/jpeg", quality),
  );
}

/** Shrinks, straightens (EXIF orientation), greys and stretches the contrast of a photo. */
export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot prepare the photo.");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // Grey, then stretch between the 2nd and 98th percentile so faded thermal print gets darker.
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
    pixels[i] = grey;
    histogram[grey]++;
  }
  const total = width * height;
  let low = 0;
  let high = 255;
  for (let seen = 0, v = 0; v < 256; v++) {
    seen += histogram[v];
    if (seen >= total * 0.02) {
      low = v;
      break;
    }
  }
  for (let seen = 0, v = 255; v >= 0; v--) {
    seen += histogram[v];
    if (seen >= total * 0.02) {
      high = v;
      break;
    }
  }
  const range = Math.max(1, high - low);
  for (let i = 0; i < pixels.length; i += 4) {
    const value = Math.min(255, Math.max(0, ((pixels[i] - low) * 255) / range));
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
  }
  context.putImageData(image, 0, 0);

  let blob = await toBlob(canvas, 0.85);
  if (blob.size > MAX_RECEIPT_PHOTO_BYTES) blob = await toBlob(canvas, 0.6);
  if (blob.size > MAX_RECEIPT_PHOTO_BYTES) throw new Error("The photo is too large. Take it again a little further away.");
  return { blob, url: URL.createObjectURL(blob), width, height };
}

let workerPromise: Promise<Worker> | null = null;
let onProgress: ((progress: OcrProgress) => void) | null = null;

function getWorker(): Promise<Worker> {
  workerPromise ??= (async () => {
    const { createWorker, PSM } = await import("tesseract.js");
    const worker = await createWorker("eng", undefined, {
      logger: (message) => {
        const stage = message.status === "recognizing text" ? "reading" : "loading";
        onProgress?.({ stage, progress: message.progress ?? 0 });
      },
    });
    await worker.setParameters({ ...OCR_PARAMETERS, tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    return worker;
  })().catch((error) => {
    workerPromise = null; // try again next time, e.g. after the connection is back
    throw error;
  });
  return workerPromise;
}

/** The text Tesseract reads in a prepared photo. The first call also downloads the reader (about 5 MB). */
export async function readReceiptText(photo: Blob, progress?: (progress: OcrProgress) => void): Promise<string> {
  onProgress = progress ?? null;
  try {
    const worker = await getWorker();
    const { data } = await worker.recognize(photo);
    return data.text;
  } catch (error) {
    if (error instanceof Error && /fetch|network|load/i.test(error.message)) {
      throw new Error("The text reader could not be downloaded. Check the connection and try again.");
    }
    throw error;
  } finally {
    onProgress = null;
  }
}
