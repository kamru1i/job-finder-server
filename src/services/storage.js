import { del, get, put } from "@vercel/blob";
import { Binary, ObjectId } from "mongodb";
import { getDb } from "../config/db.js";

export function isBlobConfigured() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

export async function saveResume({ buffer, filename, applicationId }) {
  if (isBlobConfigured()) {
    const blob = await put(`resumes/${applicationId}-${filename}`, buffer, {
      access: "private",
      contentType: "application/pdf",
      addRandomSuffix: true,
    });
    return {
      storageProvider: "vercel-blob",
      pathname: blob.pathname,
    };
  }

  const db = await getDb();
  const result = await db.collection("resumeFiles").insertOne({
    applicationId,
    filename,
    contentType: "application/pdf",
    sizeBytes: buffer.length,
    data: new Binary(buffer),
    createdAt: new Date(),
  });
  return {
    storageProvider: "mongodb",
    pathname: String(result.insertedId),
  };
}

export async function readResumeStream({ storageProvider, pathname }) {
  if (!pathname) {
    return null;
  }

  if (storageProvider === "vercel-blob") {
    const result = await get(pathname, { access: "private" });
    if (!result || result.statusCode !== 200) {
      return null;
    }
    return { stream: result.stream };
  }

  if (storageProvider === "mongodb" && ObjectId.isValid(pathname)) {
    const db = await getDb();
    const doc = await db
      .collection("resumeFiles")
      .findOne({ _id: new ObjectId(pathname) });
    if (!doc?.data) {
      return null;
    }
    const raw = doc.data.buffer ?? doc.data;
    return { buffer: Buffer.from(raw) };
  }

  return null;
}

export async function deleteResume({ storageProvider, pathname }) {
  if (!pathname) {
    return;
  }
  try {
    if (storageProvider === "vercel-blob") {
      await del(pathname);
    } else if (storageProvider === "mongodb" && ObjectId.isValid(pathname)) {
      const db = await getDb();
      await db.collection("resumeFiles").deleteOne({ _id: new ObjectId(pathname) });
    }
  } catch (err) {
    console.error("Failed to delete stored resume:", err.message);
  }
}
