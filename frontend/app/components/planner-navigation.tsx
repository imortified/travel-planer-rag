import type { ReactNode } from "react";

const sections = {
  trip: {label: "Поездка", heading: "Параметры поездки", icon: "M3 5h14v12H3zM6 3v4m8-4v4M3 9h14"},
  people: {label: "Компания", heading: "Участники и интересы", icon: "M13 16v-2a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v2m14 0v-2a3 3 0 0 0-2-3m-4-5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm3-3a3 3 0 0 1 0 6"},
  wishes: {label: "Пожелания", heading: "Пожелания и места", icon: "m10 2 2.4 5.6L18 10l-5.6 2.4L10 18l-2.4-5.6L2 10l5.6-2.4z"},
  budget: {label: "Бюджет", heading: "Бюджет и питание", icon: "M15 4a6 6 0 1 0 0 12M3 8h10M3 12h9"},
  services: {label: "Сервисы", heading: "Перелёты, отели и документы", icon: "m3 11 5 1 6-8c1.5-2 4-.2 2.5 1.6L14 9l3 5-1.5 1-3.8-3-3.3 4H6l1-2-4-2z"},
  route: {label: "Маршрут", heading: "Ваш маршрут", icon: "M4 16 16 4M7 4h9v9"},
  "my-trips": {label: "Мои поездки", heading: "Мои поездки", icon: "M5 3h10v14H5zM8 7h4m-4 3h4m-4 3h3"},
};

export type PlannerPane = keyof typeof sections;
export const plannerHeading = (pane: PlannerPane) => sections[pane].heading;

export function plannerPane(hash: string): PlannerPane {
  const key = hash.slice(1);
  return Object.hasOwn(sections, key) ? key as PlannerPane : "trip";
}

export function PlannerNav({active, count, onOpen}: {active:PlannerPane; count:number; onOpen:(pane:PlannerPane)=>void}) {
  return <nav className="planner-nav" aria-label="Разделы поездки">
    {(Object.keys(sections) as PlannerPane[]).map(pane => {
      const section = sections[pane];
      return <a key={pane} href={`#${pane}`} aria-current={active===pane ? "page" : undefined} onClick={event=>{
        if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpen(pane);
      }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round"><path d={section.icon}/></svg>
        {section.label}{pane==="my-trips" && <b>{count}</b>}
      </a>;
    })}
  </nav>;
}

export function PlannerViews<T extends string>({label, views, current, onSelect}: {
  label:string; views:ReadonlyArray<readonly [T, ReactNode]>; current:T; onSelect:(view:T)=>void;
}) {
  return <div className="planner-views" role="group" aria-label={label}>
    {views.map(([key,text])=><button key={key} type="button" aria-pressed={current===key} onClick={()=>onSelect(key)}>{text}</button>)}
  </div>;
}
