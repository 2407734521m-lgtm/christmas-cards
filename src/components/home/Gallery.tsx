"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, BookOpenCheck, PenLine } from "lucide-react";
import { ChristmasCard3D } from "@/components/ChristmasCard3D";
import { CARD_ASSETS } from "@/lib/cardAssets";
import { editorHref } from "@/lib/editor/editorLinks";
import { track } from "@/lib/analytics/track";
import { hideChristmasLoading } from "@/lib/loadingVeil";
import { playSwipe } from "@/lib/sfx";
import { CARD_TEMPLATES, TEMPLATE_MAP } from "@/lib/templates";
import type { CardTemplateId } from "@/lib/types";

const TEMPLATE_IDS = CARD_TEMPLATES.map((t) => t.id);

/**
 * Home (spec §13.1): browse the ready-made cards first, open them, and only
 * then start making one. No editing here. The cards lie fanned out as a
 * dealt hand: drag or swipe to deal through it; tap the front card to focus
 * it (the rest step aside, drag to turn and look at the cover); tap it again
 * to open it; tap empty space (or Esc) to go back to the hand.
 */
export function Gallery() {
  const [templateId, setTemplateId] = useState<CardTemplateId>(CARD_TEMPLATES[0].id);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(false);
  const tpl = TEMPLATE_MAP[templateId];
  const templateIndex = CARD_TEMPLATES.findIndex((item) => item.id === templateId);

  // Keyboard support mirrors the card hand: arrows browse, Enter opens, Esc closes.
  // Do not intercept keys while the visitor is using a real control.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("button, a, input, textarea, select, [contenteditable='true']")) return;
      if (event.repeat) return;

      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        const nextIndex = (templateIndex + direction + CARD_TEMPLATES.length) % CARD_TEMPLATES.length;
        const nextId = CARD_TEMPLATES[nextIndex]?.id;
        if (!nextId || nextId === templateId) return;
        setTemplateId(nextId);
        setOpen(false);
        setFocus(false);
        playSwipe("switch");
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        if (!open) track("card_open", { template: templateId });
        setFocus(true);
        setOpen(!open);
      } else if (event.key === "Escape" && (open || focus)) {
        event.preventDefault();
        setOpen(false);
        setFocus(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focus, open, templateId, templateIndex]);

  const choose = (id: CardTemplateId) => {
    if (id === templateId) return;
    playSwipe("switch");
    setTemplateId(id);
    setOpen(false);
    setFocus(false);
  };
  // Opening always happens on a focused card (the rest of the hand steps aside).
  const toggleOpen = () => {
    setFocus(true);
    // The hinge sounds are cued by the 3D card itself, on the frame it moves.
    if (!open) track("card_open", { template: templateId });
    setOpen((v) => !v);
  };
  // Stable for the card's lifetime (it reads the hand once at mount), so it
  // must not close over `templateId`: set state directly.
  const hand = useMemo(
    () => ({
      templateIds: TEMPLATE_IDS,
      onIndex: (i: number) => {
        setTemplateId(TEMPLATE_IDS[i]);
        setOpen(false);
        setFocus(false);
        playSwipe("switch");
      },
      onFocus: (f: boolean) => {
        setFocus(f);
        if (!f) setOpen(false);
      },
    }),
    [],
  );

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#fbfaf9] select-none">
      <header className="pointer-events-none absolute left-[calc(env(safe-area-inset-left)+1.25rem)] top-[calc(env(safe-area-inset-top)+1rem)] z-10">
        <h1 className="flex items-center gap-2">
          {/* Brand mark: the little christmas-house gift box, cut out on transparent. */}
          <img src="/assets/brand/mark.webp" alt="" className="h-10 w-auto" />
          {/* Cursive lettering with holly and snowflake accents. */}
          <img src="/assets/brand/logo.webp" alt="Christmas Cards" className="h-8 w-auto" />
        </h1>
      </header>

      <ChristmasCard3D
        templateId={templateId}
        message={tpl.defaultMessage}
        signature=""
        isOpen={open}
        isPaused={false}
        flyIn={false}
        hand={hand}
        handFocus={focus}
        onToggleOpen={toggleOpen}
        onFirstFrame={hideChristmasLoading}
      />

      <nav
        aria-label="挑选贺卡"
        className="absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+1.25rem)] z-20 mx-auto flex w-fit max-w-[calc(100vw-1.5rem)] flex-col gap-1.5 rounded-2xl border border-stone-200/80 bg-white/90 px-2.5 py-2 shadow-[0_10px_40px_rgba(0,0,0,0.08)] backdrop-blur-xl"
      >
        <div className="flex min-w-0 items-center justify-between gap-3 px-1">
          <span className="min-w-0 truncate text-[11px] font-medium text-stone-700" aria-live="polite" aria-atomic="true">
            {tpl.name}
          </span>
          <span className="shrink-0 text-[10px] text-stone-400">
            {templateIndex + 1} / {CARD_TEMPLATES.length}
            <span className="sm:hidden"> · 左右滑动</span>
            <span className="hidden sm:inline"> · 方向键切换，Enter 翻开</span>
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {CARD_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.name}
              aria-label={`看看「${t.name}」`}
              aria-pressed={templateId === t.id}
              onClick={() => choose(t.id)}
              className={`relative shrink-0 rounded-lg p-1 transition ${templateId === t.id ? "bg-stone-100" : "opacity-70 hover:opacity-100"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={CARD_ASSETS[t.id].coverSrc} alt="" className="h-9 w-[26px] rounded-[4px] object-cover shadow-sm sm:h-11 sm:w-8" />
              {templateId === t.id && <span className="absolute -bottom-0.5 left-1/2 h-0.5 w-5 -translate-x-1/2 rounded-full bg-stone-900" />}
            </button>
          ))}
          </div>
          <span className="mx-1 h-7 w-px shrink-0 bg-stone-200" />
        <button
          type="button"
          aria-label={open ? "合上贺卡" : "翻开贺卡"}
          title={open ? "合上" : "翻开"}
          onClick={toggleOpen}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-stone-700 hover:bg-stone-100"
        >
          {open ? <BookOpenCheck className="h-5 w-5" /> : <BookOpen className="h-5 w-5" />}
        </button>
        {/* Spec §13.1: start making the card that is on screen right now. */}
        <Link
          href={editorHref(templateId)}
          onClick={() => track("card_make", { template: templateId })}
          className="ml-0.5 flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 text-sm font-medium text-white transition hover:bg-stone-800"
        >
          <PenLine className="h-4 w-4" />
          <span className="whitespace-nowrap">制作贺卡</span>
          </Link>
        </div>
        <span className="sr-only">使用左右方向键切换卡片，按 Enter 翻开，按 Escape 合上。</span>
      </nav>
    </main>
  );
}
