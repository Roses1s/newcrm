"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Minus,
  Plus,
  Printer,
  RotateCw,
  Scan,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

/** Файл для просмотра: картинка или PDF (0.15.3). */
export type ViewerImage = { id: string; url: string; fileName: string; kind?: "image" | "pdf" };

const MIN_SCALE = 0.25;
const MAX_SCALE = 8;
const STEP = 1.25;

/**
 * Просмотр картинок поверх страницы (0.14.1) — вместо открытия в новой вкладке.
 * Сверху имя файла и «Скачать», снизу панель: увеличить, по размеру окна,
 * уменьшить, повернуть, печать, скачать. Закрыть — «×», Esc или клик по фону;
 * ←/→ и стрелки по краям — соседние картинки чаттера.
 * PDF (0.15.3) открываются так же — во фрейме со встроенным просмотрщиком
 * браузера (листание и масштаб — его средствами); снизу — «Открыть в новой
 * вкладке», печать и «Скачать».
 */
export function ImageViewer({
  images,
  index,
  onIndex,
  onClose,
}: {
  images: ViewerImage[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const img = images[index];
  const isPdf = img?.kind === "pdf";
  const pdfFrame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [mounted, setMounted] = useState(false);

  const count = images.length;
  const prev = useCallback(() => count > 1 && onIndex((index - 1 + count) % count), [count, index, onIndex]);
  const next = useCallback(() => count > 1 && onIndex((index + 1) % count), [count, index, onIndex]);
  const zoom = useCallback((k: number) => setScale((s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s * k))), []);
  const fit = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => setMounted(true), []);

  // Новая картинка — исходный масштаб и поворот.
  useEffect(() => {
    setScale(1);
    setRotate(0);
    setOffset({ x: 0, y: 0 });
  }, [index]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "ArrowRight") next();
      else if (isPdf) return; // масштаб PDF — у просмотрщика браузера
      else if (e.key === "+" || e.key === "=") zoom(STEP);
      else if (e.key === "-") zoom(1 / STEP);
      else if (e.key === "0") fit();
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose, prev, next, zoom, fit, isPdf]);

  function print() {
    if (isPdf) {
      // PDF печатается из своего фрейма; не вышло — открываем во вкладке.
      try {
        pdfFrame.current?.contentWindow?.focus();
        pdfFrame.current?.contentWindow?.print();
      } catch {
        window.open(img.url, "_blank", "noopener");
      }
      return;
    }
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    if (!doc) return frame.remove();
    doc.open();
    doc.write(
      `<!doctype html><title></title><style>@page{margin:1cm}html,body{margin:0;height:100%}` +
        `body{display:flex;align-items:center;justify-content:center}img{max-width:100%;max-height:100%}</style><img>`,
    );
    doc.close();
    const el = doc.querySelector("img")!;
    el.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    };
    el.onerror = () => frame.remove();
    el.src = img.url;
  }

  if (!mounted || !img) return null;

  const download = `${img.url}?download=1`;
  const tool =
    "inline-flex h-10 w-10 items-center justify-center text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:outline-none";

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-black/75 backdrop-blur-[0.125rem] animate-in fade-in-0"
      role="dialog"
      aria-modal="true"
      aria-label={`Просмотр: ${img.fileName}`}
      data-image-viewer
    >
      {/* Верхняя полоса: имя файла, «Скачать», закрыть */}
      <div className="flex h-11 shrink-0 items-center gap-3 bg-black/60 px-4 text-sm text-white">
        <span className="min-w-0 flex-1 truncate font-medium" data-viewer-name>
          {img.fileName}
        </span>
        {count > 1 && (
          <span className="font-mono text-xs text-white/60" data-viewer-counter>
            {index + 1} / {count}
          </span>
        )}
        <a
          href={download}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-white/90 hover:bg-white/10 hover:text-white"
          data-viewer-download
        >
          <Download className="h-4 w-4" />
          Скачать
        </a>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-white/85 hover:bg-white/10 hover:text-white"
          title="Закрыть (Esc)"
          aria-label="Закрыть"
          data-viewer-close
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Картинка; клик по фону — закрыть */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        onWheel={(e) => {
          if (!isPdf) zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
        }}
        data-viewer-backdrop
      >
        {isPdf ? (
          <iframe
            key={img.id}
            ref={pdfFrame}
            src={img.url}
            title={img.fileName}
            className="h-[calc(100%-5rem)] w-[calc(100%-7rem)] max-w-[75rem] rounded-md border-0 bg-white shadow-2xl"
            data-viewer-pdf
          />
        ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          key={img.id}
          src={img.url}
          alt={img.fileName}
          draggable={false}
          onPointerDown={(e) => {
            if (scale <= 1) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) setOffset({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y });
          }}
          onPointerUp={() => (drag.current = null)}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) rotate(${rotate}deg) scale(${scale})`,
          }}
          className={cn(
            "max-h-[calc(100%-5rem)] max-w-[calc(100%-7rem)] select-none object-contain shadow-2xl transition-transform duration-150",
            scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-default",
          )}
          data-viewer-image
        />
        )}

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={prev}
              className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white/85 hover:bg-black/70 hover:text-white"
              title="Предыдущий файл (←)"
              aria-label="Предыдущий файл"
              data-viewer-prev
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={next}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white/85 hover:bg-black/70 hover:text-white"
              title="Следующий файл (→)"
              aria-label="Следующий файл"
              data-viewer-next
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}

        {/* Нижняя панель инструментов */}
        <div
          className="absolute bottom-3 left-1/2 flex -translate-x-1/2 overflow-hidden rounded-lg bg-black/70 shadow-lg"
          data-viewer-toolbar
        >
          {isPdf ? (
            <a
              href={img.url}
              target="_blank"
              rel="noopener noreferrer"
              className={tool}
              title="Открыть в новой вкладке"
              aria-label="Открыть в новой вкладке"
              data-viewer-open-tab
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          ) : (
          <>
          <button type="button" className={tool} onClick={() => zoom(STEP)} title="Увеличить (+)" aria-label="Увеличить">
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" className={tool} onClick={fit} title="По размеру окна (0)" aria-label="По размеру окна">
            <Scan className="h-4 w-4" />
          </button>
          <button type="button" className={tool} onClick={() => zoom(1 / STEP)} title="Уменьшить (−)" aria-label="Уменьшить">
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            className={tool}
            onClick={() => setRotate((r) => r + 90)}
            title="Повернуть"
            aria-label="Повернуть"
          >
            <RotateCw className="h-4 w-4" />
          </button>
          </>
          )}
          <button type="button" className={tool} onClick={print} title="Печать" aria-label="Печать">
            <Printer className="h-4 w-4" />
          </button>
          <a href={download} className={tool} title="Скачать" aria-label="Скачать">
            <Download className="h-4 w-4" />
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}
