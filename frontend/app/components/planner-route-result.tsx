import { useMemo } from "react";
import { money, type Explanation, type Route, type Trip } from "../../lib/api";
import { destinationName } from "../../lib/destinations";
import { AgePricingNotice } from "./age-pricing-notice";
import { BudgetBreakdown } from "./budget-breakdown";
import { CatalogStatus } from "./catalog-status";
import { FlightSummary } from "./flight-summary";
import { LodgingSummary } from "./lodging-summary";
import { PlannerViews } from "./planner-navigation";
import { PoiFacts } from "./poi-facts";
import { RouteDays } from "./route-days";
import { RouteExplanation } from "./route-explanation";
import { RouteMap } from "./route-map";
import { RouteObjective } from "./route-objective";
import { RoutePace } from "./route-pace";
import { SolverStatus } from "./solver-status";
import { VisaReport } from "./visa-report";

const views = [["map","Карта"],["days","По дням"],["cost","Расходы"],["info","Подробности"]] as const;
export type ResultView = typeof views[number][0];

export function PlannerRouteResult({route,trip,view,onView,visible,busy,onBusy,onGenerated,reasonLabels,fallbackNames}: {
  route:Route; trip:Trip; view:ResultView; onView:(view:ResultView)=>void; visible:boolean;
  busy:boolean; onBusy:(busy:string)=>void; onGenerated:(value:Explanation)=>void;
  reasonLabels:Record<string,string>; fallbackNames:Record<string,string>;
}) {
  const result = route.result;
  const names = useMemo(()=>result.data_context ? Object.fromEntries(result.data_context.pois.map(p=>[p.id,p.name])) : fallbackNames,[result.data_context,fallbackNames]);
  return <section className="result card" aria-label="Выбранный маршрут">
    <div className="result-header"><span className="eyebrow">ВАШ ПЛАН</span><span className="badge">Маршрут №{route.id}</span></div>
    <h2>Поездка: {destinationName(trip.destination)}</h2>
    <p className="muted">{trip.travel_date || "Дата не задана"}{trip.end_date && trip.end_date!==trip.travel_date ? ` — ${trip.end_date}` : ""} · {route.algorithm}</p>
    <div className={`verdict ${result.is_feasible?"valid":"invalid"}`}>
      {result.is_feasible ? "✓ Бюджет и расписание проверены" : result.solver?.status==="UNKNOWN" ? "! За доступное время маршрут не найден; невозможность не доказана" : "! Найдены ограничения — маршрут не выполним"}
    </div>
    <div className="stats">
      <div><small>{result.budget_breakdown?.scope==="trip_estimate" ? "Учтённые расходы с оценками" : "Расходы на остановки"}</small><strong>{money(result.budget_breakdown?.known_total ?? result.total_cost)}</strong></div>
      <div><small>Бюджет группы</small><strong>{money(trip.budget)}</strong></div>
      <div><small>Остановок в плане</small><strong>{result.visits.length}</strong></div>
    </div>
    <SolverStatus report={result.solver}/>
    {!!result.reasons.length && <div className="message error">{result.reasons.map(r=><p key={r}>{reasonLabels[r.split(":")[0]] || r}</p>)}</div>}
    <PlannerViews label="Просмотр маршрута" views={views} current={view} onSelect={onView}/>
    <div hidden={view!=="map"}>
      {result.is_feasible ? <RouteMap key={route.id} route={route} trip={trip} names={names} visible={visible && view==="map"}/> : <p className="hint">Карта появится для выполнимого маршрута.</p>}
    </div>
    <div hidden={view!=="days"}>
      <AgePricingNotice route={route}/>
      <RouteDays route={route} trip={trip} names={names}/>
    </div>
    <div hidden={view!=="cost"}>
      <BudgetBreakdown value={result.budget_breakdown} flightSelected={!!trip.flight_snapshot}/>
      <LodgingSummary value={trip.lodging_snapshot} members={trip.participants_snapshot}/>
      <FlightSummary value={trip.flight_snapshot} members={trip.participants_snapshot}/>
      {!result.budget_breakdown && !trip.lodging_snapshot && !trip.flight_snapshot && <p className="hint">Сумма расходов приведена в сводке. Для этого результата подробная разбивка отсутствует.</p>}
    </div>
    <div hidden={view!=="info"}>
      {result.is_feasible && <RouteObjective report={result.objective} trip={trip}/>}
      <RoutePace summary={result.planning_summary}/>
      <CatalogStatus snapshot={result.data_context?.catalog_snapshot} saved/>
      <h3 className="subheading">Интересы участников</h3>
      {trip.participants_snapshot.map(m=>{
        const satisfaction=result.satisfaction[String(m.user_id)]||0;
        return <div className="satisfaction" key={m.user_id}>
          <span>{m.name}</span><meter aria-label={`Интерес участника ${m.name}`} min="0" max="1" value={satisfaction}/><b>{Math.round(satisfaction*100)}%</b>
        </div>;
      })}
      <p className="hint">Средний интерес к категориям посещённых мест. Это оценка предпочтений, а не гарантия впечатлений.</p>
      {trip.destination!=="Demo City" && <VisaReport report={route.visa_report}/>}
      {result.is_feasible && result.validation?.is_valid && <RouteExplanation key={route.id} route={route} disabled={busy} onBusy={onBusy} onGenerated={onGenerated}/>}
      <details className="checks">
        <summary>Проверки и происхождение данных</summary>
        <p>{result.validation ? `${result.validation.is_valid ? "Пройдены" : "Есть нарушения"} · пересчитанная стоимость ${money(result.validation.computed_cost)}` : "Для старого результата отчёт отсутствует"}</p>
        {result.validation?.violations.map((v,i)=><p key={i}>{reasonLabels[v.code] || v.message}{v.place_id ? ` · ${names[v.place_id] || v.place_id}` : ""}</p>)}
        <p>{route.data_source}</p>
        <p>{result.data_context ? "Автомобильные переезды OSRM. Данные OSM могут быть неполными. Длительность посещений — правило планирования. Стоимость билетов рассчитана по сохранённым условиям; индивидуальные тарифы приведены у посещений. Питание — явно описанные заказы в кафе. Остальное питание, дополнительные заказы, неподтверждённые скидки и сборы не включены в стоимость остановок. Жильё и транспорт учитываются отдельно, если введены оценки; бронирование и наличие мест не подтверждены. Возвращение к жилью не моделируется." : "Демонстрационные места и время переездов."}</p>
        {result.data_context && <p>{result.data_context.attribution} · Данные получены {new Date(result.data_context.fetched_at).toLocaleString("ru-RU")}</p>}
        {result.data_context?.pois.filter(p=>p.provenance).map(p=><div key={p.id}><b>{p.name}</b><PoiFacts poi={p} sources/></div>)}
      </details>
    </div>
  </section>;
}
