import type { SavedSong } from "./library";

const endpoint = import.meta.env.BASE_URL + "api/songs";
interface Listing { publisher: boolean; songs: {id: string; title: string}[] }

async function request(id = "", body?: object) {
  const res = await fetch(endpoint + (id ? "?id=" + encodeURIComponent(id) : ""), {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(res.status === 409 ? "this song is already shared" :
    res.status === 403 ? "open your publisher key to enable sharing" : "shared songs unavailable");
  return res.json();
}

export const sharedList = (): Promise<Listing> => request();
export const unlockPublishing = async (file: File) => {
  if (file.size > 256) throw new Error("invalid publisher key");
  await request("", { action: "unlock", key: (await file.text()).trim() });
};
export const removeShared = (id: string) => request(id, { action: "remove" });

export async function sharedFile(id: string) {
  const { title, format, data } = await request(id);
  return { title, file: new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], "score." + format) };
}

export async function publish(record: SavedSong) {
  const format = (record.playbackName ?? record.name).split(".").pop()?.toLowerCase();
  const file = new Blob([record.file]);
  if (file.size > 3000000) throw new Error("shared scores can be up to 3 MB");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  await request("", { action: "publish", title: record.title, format, data, reviewed: true });
}
