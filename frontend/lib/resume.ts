const MAX_BYTES = 5 * 1024 * 1024;

/** Extracts text in the browser; the file itself is never uploaded. */
export async function readResume(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error("File is over 5 MB.");
  if (/\.txt$/i.test(file.name) || file.type === "text/plain") return file.text();
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") throw new Error("Upload a PDF or TXT file.");

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, 10); n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    pages.push(items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join(""));
  }
  await task.destroy();
  const text = pages.join("\n").trim();
  if (!text) throw new Error("No selectable text found (scanned PDF?). Paste the text instead.");
  return text;
}

const PROJECT_FILE_RE = /\.(md|markdown|json|txt|ya?ml|toml)$/i;

/** Reads uploaded project files (README.md, package.json, requirements.txt, etc.) in the browser. */
export async function readProjectFiles(files: FileList | File[]): Promise<string> {
  const list = Array.from(files);
  if (!list.length) return "";
  const sections: string[] = [];
  for (const file of list) {
    if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 5 MB.`);
    const isTextMime = file.type.startsWith("text/") || file.type === "application/json";
    if (!PROJECT_FILE_RE.test(file.name) && !isTextMime) {
      throw new Error(`Unsupported file "${file.name}". Upload README.md, package.json, requirements.txt, or a .md/.json/.txt file.`);
    }
    const text = (await file.text()).trim();
    if (!text) continue;
    sections.push(list.length > 1 || /package\.json|requirements\.txt/i.test(file.name) ? `--- ${file.name} ---\n${text}` : text);
  }
  const combined = sections.join("\n\n").trim();
  if (!combined) throw new Error("The selected file was empty.");
  return combined.slice(0, 30_000);
}
