export const img = (seed: string, w: number, h: number) =>
  `https://picsum.photos/seed/${encodeURIComponent(seed)}/${w}/${h}`;

export const coverUrl = (code: string) => img(code, 600, 600);

export type Scene = { number: number; code: string; square: string; wide: string | null; squareDownload?: string | null };

export function scenesFor(code: string, sceneCount: number, format: "current" | "legacy"): Scene[] {
  const arr: Scene[] = [];
  for (let i = 1; i <= sceneCount; i++) {
    const n = String(i).padStart(2, "0");
    arr.push({
      number: i,
      code: `SC-${code}-${n}`,
      square: img(`${code}-${n}-sq`, 900, 900),
      wide: format === "current" ? img(`${code}-${n}-wide`, 720, 1280) : null,
    });
  }
  return arr;
}

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export function shortDate(iso: string) {
  const d = new Date(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
