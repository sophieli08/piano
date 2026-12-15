import scores from "./scores.json";
import { featured, findPieces, searchOnline, type Piece } from "./search";

const home: Piece[] = [
  { id: "liszt", title: "Liebestraum No. 3", composer: "Franz Liszt" },
  { id: "city-of-stars.musicxml", title: "City of Stars", composer: "Justin Hurwitz" },
  { id: "mia-and-sebastians-theme.musicxml", title: "Mia + Sebastian’s Theme", composer: "Justin Hurwitz" },
  { id: "ode-to-joy.musicxml", title: "Ode to Joy", composer: "Ludwig van Beethoven" },
  { id: "waltz-in-a-minor.musicxml", title: "Waltz in A Minor", composer: "Frédéric Chopin" },
].map(item => ({ ...item, source: "library", sheet: true }));

export function finder(menu: HTMLDetailsElement, open: (piece: Piece) => void) {
  const input = menu.querySelector("input")!;
  const list = document.getElementById("results")!;
  const usual = document.getElementById("collections")!;
  const panel = menu.querySelector<HTMLElement>(".song-panel")!;
  let lookup: AbortController | undefined;

  function show(pieces: Piece[]) {
    for (const piece of pieces) {
      const button = document.createElement("button");
      const text = document.createElement("span");
      const byline = document.createElement("span");
      const format = document.createElement("small");
      text.textContent = piece.title;
      byline.textContent = [piece.composer, piece.source, piece.detail].filter(Boolean).join(" / ");
      text.append(byline);
      format.textContent = piece.sheet ? "sheet" : "MIDI → sheet";
      button.append(text, format);
      button.onclick = () => open(piece);
      list.append(button);
    }
  }

  function render() {
    lookup?.abort();
    const query = input.value.trim();
    usual.hidden = !!query;
    list.hidden = !query;
    list.replaceChildren();
    panel.scrollTop = 0;
    if (!query) return;
    const matches = findPieces([...home, ...featured, ...scores], query);
    const message = document.createElement("p");
    message.setAttribute("role", "status");
    message.textContent = matches.length ? matches.length + (matches.length === 1 ? " result" : " results") :
      "no matches in the library";
    list.append(message);
    const more = document.createElement("button");
    more.textContent = "search online for free music";
    more.className = "search-more";
    more.onclick = async () => {
      const request = lookup = new AbortController();
      more.disabled = true;
      more.textContent = "searching Online Sequencer + BitMidi…";
      try {
        const { tracks, unavailable } = await searchOnline(query, request.signal);
        if (request.signal.aborted) return;
        const seen = new Set(matches.map(piece => piece.id));
        const additions = tracks.filter(piece => {
          if (seen.has(piece.id)) return false;
          seen.add(piece.id);
          return true;
        });
        list.replaceChildren(message);
        message.textContent = additions.length
          ? "community arrangements / sheet generated from MIDI"
          : "no additional matches / try just the title";
        if (unavailable.length) {
          more.disabled = false;
          more.textContent = unavailable.join(" + ") + " unavailable / retry";
          list.append(more);
          if (unavailable.length === 2) message.textContent = "online search failed";
        }
        show([...matches, ...additions]);
      } catch {
        if (request.signal.aborted) return;
        more.disabled = false;
        more.textContent = "search unavailable / retry";
      }
    };
    if (query.length >= 2 && query.length <= 100) list.append(more);
    show(matches);
  }
  input.oninput = render;
  input.onkeydown = event => {
    if (event.key === "Enter") {
      event.preventDefault();
      (list.querySelector<HTMLButtonElement>("button:not(.search-more)") ?? list.querySelector("button"))?.click();
    }
  };
  menu.addEventListener("toggle", () => {
    if (menu.open && matchMedia("(hover: hover)").matches && document.activeElement === menu.querySelector("summary")) {
      input.focus({ preventScroll: true });
    } else if (!menu.open) {
      lookup?.abort();
      input.value = "";
      render();
    }
  });
  return {
    byId: (id: string) => featured.find(s => s.id === id) ?? scores.find(s => s.id === id),
    suggest(query: string) {
      menu.open = true;
      input.value = query;
      render();
      input.focus();
    },
  };
}
