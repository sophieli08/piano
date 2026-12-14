// Change the cache schema only when the transcription output changes.
export const PDF_READER_VERSION = 3;
const WORKER_BUILD = 6;

export async function fingerprint(data: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export interface PrintedPage { image: Blob; heads: [number, number][] }
type Result = { pages: PrintedPage[] } | { playable: File; optical: boolean; attached?: File; title?: string };

// Reuse initialized inference sessions for consecutive imports. A failed or
// canceled job discards its worker, including any messages still in flight.
let idle: Worker | undefined;
let expiry: number;
export async function recognizePdf(name: string, pdfData: ArrayBuffer, signal: AbortSignal,
  progress: (message: string) => void, edition: boolean): Promise<Result> {
  if (!new TextDecoder().decode(pdfData.slice(0, 1024)).includes("%PDF-")) throw new Error("missing PDF header");
  signal.throwIfAborted();
  progress(edition ? "opening the original pages…" : "reading printed notes…");
  clearTimeout(expiry);
  const worker = idle ?? new Worker(`${import.meta.env.BASE_URL}pdf-reader/reader.js?v=${WORKER_BUILD}`, { type: "module" });
  idle = undefined;
  let optical = false;
  let attached: File | undefined;
  let title: string | undefined;
  let cancel: () => void;
  try {
    const result = await new Promise<Result>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = (event) => reject(new Error(event.message || "the PDF reader could not start"));
      worker.onmessageerror = () => reject(new Error("the PDF reader stopped unexpectedly"));
      worker.onmessage = ({ data }) => {
        switch (data.type) {
          case "title": title = data.title; break;
          case "attachment":
            attached = new File([data.bytes], data.name);
            break;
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
          case "edition": resolve({ pages: data.pages }); break;
          case "done":
            resolve({ playable: new File([data.musicxml], name.replace(/\.pdf$/i, "") + ".musicxml"),
              optical, attached, title });
            break;
          case "error": reject(new Error(data.error)); break;
        }
      };
      worker.postMessage({ type: edition ? "edition" : "read_engraved", data: { pdfData } });
    });
    worker.onmessage = worker.onmessageerror = worker.onerror = null;
    idle = worker;
    expiry = window.setTimeout(() => { worker.terminate(); idle = undefined; }, 60000);
    return result;
  } catch (error) {
    worker.terminate();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel!);
  }
}
