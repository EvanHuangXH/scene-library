"use client";
// 品类封面渐进加载：滚动到哪个品类卡就按需取签名封面（性能优化 0007）
// 服务端只渲染前 100 个热门品类封面，其余由本组件用 IntersectionObserver 分批加载。
import { useEffect, useRef } from "react";

const BATCH = 40;

export function CategoryCovers({ categories }: { categories: string[] }) {
  const done = useRef(new Set<string>());
  const queue = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>(".cat-card[data-cat]"));
    const byCat = new Map(cards.map((el) => [el.dataset.cat ?? "", el]));

    const apply = (cat: string, url: string) => {
      const card = byCat.get(cat);
      if (!card) return;
      const media = card.querySelector<HTMLElement>(".cat-media");
      const hint = card.querySelector<HTMLElement>(".nocover-hint");
      if (!media || !hint) return;
      const img = document.createElement("img");
      img.src = url;
      img.alt = cat;
      img.loading = "lazy";
      media.classList.remove("no-cover");
      hint.replaceWith(img);
    };

    const flush = async () => {
      if (!queue.current.length) return;
      const batch = queue.current.splice(0, BATCH);
      batch.forEach((c) => done.current.add(c));
      try {
        const res = await fetch("/api/category-covers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ categories: batch }),
        });
        const data = await res.json().catch(() => ({ covers: {} as Record<string, string> }));
        for (const [cat, url] of Object.entries((data.covers ?? {}) as Record<string, string>)) apply(cat, url);
      } catch { /* 失败静默：占位图保留 */ }
      if (queue.current.length) void flush();
    };

    const schedule = (cat: string) => {
      if (done.current.has(cat) || queue.current.includes(cat)) return;
      queue.current.push(cat);
      if (!timer.current) timer.current = setTimeout(() => { timer.current = null; void flush(); }, 150);
    };

    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) schedule((e.target as HTMLElement).dataset.cat ?? ""); }),
      { rootMargin: "600px" });
    cards.forEach((el) => {
      const cat = el.dataset.cat ?? "";
      if (cat && el.querySelector(".nocover-hint")) io.observe(el);
    });

    // 首屏立即加载前两批，避免等滚动
    categories.slice(0, BATCH).forEach(schedule);
    void flush();

    return () => { io.disconnect(); if (timer.current) clearTimeout(timer.current); };
  }, [categories]);

  return null;
}
