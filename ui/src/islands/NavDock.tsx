import React, { useEffect, useRef } from "react";
import { AnimatedTopDock } from "@designcodeio/threeui/components/AnimatedTopDock";

type Props = { onNavigate: (view: string) => void };

const ITEMS: Array<{ view: string; label: string }> = [
  { view: "dashboard", label: "الرئيسية" },
  { view: "library", label: "المكتبة" },
  { view: "extras", label: "التحديثات" },
  { view: "downloads", label: "التحميلات" },
  { view: "sources", label: "المصادر" },
];

/**
 * The real ThreeUI dock controller drives the spring/proximity animation.
 * We relabel its links and route its clicks into the app's hash navigation.
 */
export function NavDock({ onNavigate }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const nav = useRef(onNavigate);
  nav.current = onNavigate;

  useEffect(() => {
    const root = host.current;
    if (!root) return;
    const logo = root.querySelector<HTMLElement>(".animated-top-dock__logo");
    if (logo) {
      logo.dataset.view = ITEMS[0].view;
      logo.setAttribute("aria-label", ITEMS[0].label);
    }
    root.querySelectorAll<HTMLElement>(".animated-top-dock__link").forEach((link, index) => {
      const item = ITEMS[index + 1];
      if (!item) return;
      const label = link.querySelector("span:last-child");
      if (label) label.textContent = item.label;
      link.dataset.view = item.view;
      link.setAttribute("aria-label", item.label);
    });
    const click = (event: Event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>("[data-view]");
      if (target?.dataset.view) nav.current(target.dataset.view);
    };
    root.addEventListener("click", click);
    return () => root.removeEventListener("click", click);
  }, []);

  return (
    <div ref={host} className="romui-dock-host" dir="rtl">
      <AnimatedTopDock variant="sable" proximity={150} spring={0.22} damping={0.72} widthGrowth={15} heightGrowth={12} />
    </div>
  );
}
