export const PDF_READER_VERSION = 3;

// pdf2music recognizes the score locally in a dedicated worker.
export async function recognizePdf(file: File, signal: AbortSignal, progress: (message: string) => void) {
  if (!(await file.slice(0, 1024).text()).includes("%PDF-")) throw new Error("missing PDF header");
  signal.throwIfAborted();
  progress("reading printed notes…");
  const pdfData = await file.arrayBuffer();
  signal.throwIfAborted();
  const worker = new Worker(`${import.meta.env.BASE_URL}pdf-reader/reader.js?v=${PDF_READER_VERSION}`, { type: "module" });
  let optical = false;
  let cancel: () => void;
  try {
    const xml = await new Promise<string>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = (event) => reject(new Error(event.message || "the PDF reader could not start"));
      worker.onmessageerror = () => reject(new Error("the PDF reader stopped unexpectedly"));
      worker.onmessage = ({ data }) => {
        switch (data.type) {
          case "fallback":
            optical = true;
            progress("using optical recognition… first use downloads about 150 MB");
            worker.postMessage({ type: "init" });
            break;
          case "cv_ready":
            worker.postMessage({ type: "load_models" });
            break;
          case "models_loaded":
            worker.postMessage({ type: "process_pdf", data: { pdfData } }, [pdfData]);
            break;
          case "progress":
            if (data.message === "Creating inference sessions...") {
              progress("starting the score reader…");
            } else if (typeof data.progress === "number") {
              progress(`loading recognition models… ${Math.round(data.progress * 100)}%`);
            } else {
              progress(data.message);
            }
            break;
          case "done": resolve(data.musicxml); break;
          case "error": reject(new Error(data.error)); break;
        }
      };
      // Keep our copy for the optical reader if the document is a scan.
      worker.postMessage({ type: "read_engraved", data: { pdfData } });
    });
    const playable = new File([xml], file.name.replace(/\.pdf$/i, "") + ".musicxml", { type: "application/xml" });
    return { playable, optical };
  } finally {
    worker.terminate();
    signal.removeEventListener("abort", cancel!);
  }
}
