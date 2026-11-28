import React, { useEffect, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useMotionValueEvent, useSpring } from "framer-motion";
import { ArrowUpRight, Download, Library } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { SquiCircleFilterStatic } from "@/components/ui/skiper-ui/skiper63";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/skiper-ui/skiper101";

export type IslandState = {
  page: string;
  libraryCount: number;
  roots: number;
  active: number;
  done: number;
  percent: number;
  title: string;
  speed: string;
  eta: string;
};

const initial: IslandState = {
  page: "الرئيسية",
  libraryCount: 0,
  roots: 0,
  active: 0,
  done: 0,
  percent: 0,
  title: "",
  speed: "—",
  eta: "—",
};

let snapshot: IslandState = initial;
const listeners = new Set<() => void>();

export function publishIsland(next: Partial<IslandState>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot() {
  return snapshot;
}

type Props = { onNavigate: (view: string) => void };

export function Island({ onNavigate }: Props) {
  const state = useSyncExternalStore(subscribe, getSnapshot);
  const [open, setOpen] = useState(false);
  const spring = useSpring(0, { stiffness: 140, damping: 22 });
  const [shownPercent, setShownPercent] = useState(0);
  useMotionValueEvent(spring, "change", (value) => setShownPercent(Math.round(value)));
  useEffect(() => { spring.set(state.percent || 0); }, [state.percent, spring]);

  const busy = state.active > 0;
  return (
    <TooltipProvider delayDuration={120}>
      <SquiCircleFilterStatic />
      <motion.div
        layout
        className={`romui-island ${busy ? "is-busy" : ""} ${open ? "is-open" : ""}`}
        initial={{ opacity: 0, y: -14, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 24 }}
        onHoverStart={() => setOpen(true)}
        onHoverEnd={() => setOpen(false)}
      >
        <span className="romui-island-blob" aria-hidden="true" />
        <div className="romui-island-core">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="romui-island-trigger"
                onClick={() => onNavigate("downloads")}
                aria-label="التحميلات"
              >
                <span className="romui-island-mark"><Download size={13} strokeWidth={2.4} /></span>
                <span className="romui-island-copy">
                  <strong>{busy ? state.title || "جارٍ التحميل" : state.page}</strong>
                  <small>{busy ? `${shownPercent}% • ${state.speed}` : `${state.libraryCount} لعبة في المكتبة`}</small>
                </span>
                {busy && <Badge className="romui-island-badge">{state.active}</Badge>}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="romui-island-tooltip">
              <ArrowUpRight size={12} /> اضغط لفتح التحميلات • {state.done} مكتمل
            </TooltipContent>
          </Tooltip>
        </div>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              className="romui-island-detail"
              initial={{ opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -6 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
            >
              <Card className="romui-island-card" size="sm">
                <CardContent className="romui-island-card-content">
                  <div className="romui-island-row">
                    <span><Library size={12} /> المكتبة</span>
                    <b>{state.libraryCount}</b>
                  </div>
                  <div className="romui-island-row">
                    <span><Download size={12} /> التحميلات</span>
                    <b>{state.active} نشط / {state.done} مكتمل</b>
                  </div>
                  <div className="romui-island-row">
                    <span>المجلدات</span>
                    <b>{state.roots}</b>
                  </div>
                  <Progress value={busy ? shownPercent : 100} className="romui-island-progress" />
                  <Button size="xs" variant="secondary" className="romui-island-button" onClick={() => onNavigate("downloads")}>
                    فتح مركز التحميلات <ArrowUpRight size={12} />
                  </Button>
                </CardContent>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </TooltipProvider>
  );
}
