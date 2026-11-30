"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AccountGate } from "./components/account-gate";
import { PlannerNav, PlannerViews, plannerHeading, plannerPane, type PlannerPane } from "./components/planner-navigation";
import { PlannerRouteResult, type ResultView } from "./components/planner-route-result";
import { ThemeSwitcher } from "./components/theme-switcher";
import type { Account, SavedTraveller } from "../lib/api";
import { reuseTraveller } from "../lib/travellers";
import { ensurePeriodCatalog, periodCatalogKey } from "../lib/period-catalog";
import { PoiFacts } from "./components/poi-facts";
import { RouteComparison } from "./components/route-comparison";
import { TextRequest } from "./components/text-request";
import { SemanticInterests } from "./components/semantic-search";
import { TravelDocuments, VisaReport, emptyProfile } from "./components/visa-report";
import { CatalogStatus } from "./components/catalog-status";
import { destinationName, type DestinationInfo } from "../lib/destinations";
import { TripCostForm } from "./components/trip-cost-form";
import { LodgingSearch, type SelectedLodging } from "./components/lodging-search";
import { FlightSearch } from "./components/flight-search";
import type { PickedFlight } from "../lib/flights";
import { XoteloSearch } from "./components/xotelo-search";
import type { PickedQuote } from "../lib/xotelo";
import { MemberAge } from "./components/member-age";
import { ageProfile } from "../lib/ages";
import { amount, costPayload, defaultCostDraft, requireSelectedFlightBudget, type CostDraft } from "../lib/trip-costs";
import { paceNames } from "./components/route-pace";
import type { AgeProfile, PaceMode, PaceSettings } from "../lib/api";
import type { CatalogSnapshot, CatalogResponse } from "../lib/api";
import { api, clock, money, minutes, type Group, type Trip, type Route, type RouteSet, type Poi, type Interests, type ParseOutput, type TravelProfile, type Explanation, type VisaReport as VisaData } from "../lib/api";

type Draft = {key: number; name: string; interests: Interests; userId?: number; joined?: boolean; profileId?:number; travel_profile?:TravelProfile; age_profile?:AgeProfile};
type PendingConstraint = {key:string;name:string;kind:"mandatory"|"excluded"};
type PlannerResult = {trip:Trip; route?:Route; comparison?:RouteSet; draftKey?:string};
const wishesViews = [["text","Описание поездки"],["ideas","По интересам"],["catalog","Каталог мест"]] as const;
const serviceViews = [["flight","Перелёты"],["hotel","Отели"],["visa","Документы"]] as const;
const normalized=(text:string)=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase().trim();
const categories = [["history", "История"], ["nature", "Природа"], ["food", "Еда"], ["art", "Искусство"]];
const demoPois: Poi[] = [{id:"museum",name:"Музей",eligible:true,issues:[]}, {id:"market",name:"Рынок",eligible:true,issues:[]}, {id:"park",name:"Парк",eligible:true,issues:[]}];
const demoPoiNames = Object.fromEntries(demoPois.map(p=>[p.id,p.name]));
const issueNames: Record<string,string> = {unknown_price:"Нет цены", unknown_closed_or_unsupported_hours:"Нет подходящих часов", restricted_access:"Ограничен доступ", curation_outside_validity:"Данные требуют повторной проверки", unsupported_conditional_access_or_fee:"Условный доступ"};
issueNames.catalog_expired="Срок свежести каталога истёк";
issueNames.curation_review_expired="Срок ручной проверки истёк";
const reasonNames: Record<string,string> = {mandatory_excluded_conflict:"Место одновременно обязательно и запрещено", no_feasible_visits:"Не найдено допустимых посещений", mandatory_not_scheduled:"Обязательное место не включено", budget_exceeded:"Превышен бюджет", cost_mismatch:"Стоимость рассчитана неверно", duplicate_visit_across_days:"Место повторяется в разные дни", unreachable_arrival:"Недостаточно времени на переезд", outside_opening_hours:"Посещение вне часов работы", missing_travel_time:"Нет данных о переезде"};
reasonNames.cp_sat_unknown="Время поиска закончилось без решения; невозможность не доказана";
reasonNames.cp_sat_infeasible="Допустимого маршрута нет при заданных данных и ограничениях";
reasonNames.daily_visit_limit="Превышен лимит посещений за день";
reasonNames.daily_load_limit="Превышена дневная нагрузка выбранного темпа";
reasonNames.insufficient_rest="Недостаточно времени на перерыв между посещениями";

export default function Home() {
  return <AccountGate>{(account,onLogout)=><Planner key={account.id} account={account} onLogout={onLogout}/>}</AccountGate>;
}

function Planner({account,onLogout}:{account:Account;onLogout:()=>Promise<void>}) {
  const [savedGroups,setSavedGroups]=useState<Group[]>([]);
  const [travellers,setTravellers]=useState<SavedTraveller[]>([]);
  const [name,setName] = useState("Наше путешествие");
  const [members,setMembers] = useState<Draft[]>([
    {key:1,name:"",interests:{history:1,nature:0.5,food:0.5,art:0.5}},
    {key:2,name:"",interests:{history:0.5,nature:1,food:0.5,art:0.5}},
  ]);
  const key = useRef(3);
  const [gid,setGid] = useState<number>();
  const [loadId,setLoadId] = useState("");
  const [destination,setDestination] = useState("Demo City");
  const [destinations,setDestinations] = useState<DestinationInfo[]>([{id:"Demo City",name:"Демо-город",synthetic:true},{id:"Lisbon",name:"Лиссабон",synthetic:false}]);
  const destinationInfo=destinations.find(city=>city.id===destination);
  const [date,setDate] = useState("");
  const [endDate,setEndDate] = useState("");
  const [purpose,setPurpose] = useState("tourism");
  const [visaPreview,setVisaPreview] = useState<{signature:string;report:VisaData}>();
  const visaInput={destination,travel_date:date || null,end_date:endDate || null,purpose,travellers:members.map(m=>({name:m.name.trim(),profile:m.travel_profile || emptyProfile}))};
  const visaSignature=JSON.stringify(visaInput);
  const [budget,setBudget] = useState("100");
  const [costDraft,setCostDraft] = useState(defaultCostDraft);
  const [selectedLodging,setSelectedLodging] = useState<SelectedLodging>();
  const [selectedQuote,setSelectedQuote] = useState<PickedQuote>();
  const [selectedFlight,setSelectedFlight] = useState<PickedFlight>();
  const [start,setStart] = useState("09:00");
  const [end,setEnd] = useState("18:00");
  const [algorithm,setAlgorithm] = useState("beam");
  const [pace,setPace] = useState<PaceMode>("balanced");
  const [paceProfiles,setPaceProfiles] = useState<Partial<Record<PaceMode,PaceSettings>>>({});
  const [solverLimit,setSolverLimit] = useState("5");
  const [pois,setPois] = useState<Poi[]>(demoPois);
  const [poiFilter,setPoiFilter] = useState("");
  const [onlyEligible,setOnlyEligible] = useState(true);
  const visiblePois=useMemo(()=>pois.filter(p=>(!onlyEligible || p.eligible) && (!poiFilter.trim() || normalized(p.name).includes(normalized(poiFilter)) || p.id.includes(poiFilter.trim()))).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||a.name.localeCompare(b.name,"ru")),[pois,poiFilter,onlyEligible]);
  const [choices,setChoices] = useState<Record<string,string>>({});
  const [pendingConstraints,setPendingConstraints] = useState<PendingConstraint[]>([]);
  const [catalogKey,setCatalogKey] = useState("Demo City");
  const [catalogSnapshot,setCatalogSnapshot] = useState<CatalogSnapshot>();
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [semanticQuery,setSemanticQuery] = useState("");
  const [trips,setTrips] = useState<Trip[]>([]);
  const [pane,setPane] = useState<PlannerPane>("trip");
  const [wishView,setWishView] = useState<typeof wishesViews[number][0]>("text");
  const [serviceView,setServiceView] = useState<typeof serviceViews[number][0]>("flight");
  const [resultView,setResultView] = useState<ResultView>("map");
  const [focusRequest,setFocusRequest] = useState<{id:string}>();
  const completedFocus = useRef<typeof focusRequest>(undefined);
  const [invalidField,setInvalidField] = useState<string>();
  const [draftResult,setDraftResult] = useState<PlannerResult>();
  const [savedResult,setSavedResult] = useState<PlannerResult>();
  const pendingTrip = useRef<{signature: string; trip: Trip} | undefined>(undefined);
  const lodgingContext=JSON.stringify({destination,date,endDate,guests:members.map(m=>({key:m.key,name:m.name,age:m.age_profile}))});
  const draftKey=JSON.stringify({
    name:name.trim(), destination,date,endDate,purpose,budget,start,end,algorithm,pace,
    solverLimit:algorithm==="cp-sat" ? solverLimit : undefined,
    members:members.map(m=>({name:m.name.trim(),interests:m.interests,travel_profile:m.travel_profile,age_profile:m.age_profile})),
    costs:costDraft.budgetEnabled ? [costDraft.lodging,costDraft.flights,costDraft.transport,costDraft.reserve] : null,
    meals:costDraft.mealsEnabled && destination!=="Demo City" ? {
      mode:costDraft.mealMode, slots:Object.entries(costDraft.meals).filter(([,meal])=>meal.enabled),
    } : null,
    flight:selectedFlight?.choice, hotel:selectedLodging?.plan, quote:selectedQuote?.choice,
    semanticQuery,pendingConstraints,choices:Object.entries(choices).filter(([,value])=>value!=="optional").sort(([a],[b])=>a.localeCompare(b)),
  });
  const stale=!!draftResult && draftResult.draftKey!==draftKey;

  useEffect(()=>{
    const followHash=()=>{
      const next=plannerPane(window.location.hash);
      setPane(next);
      if(next!=="route")setSavedResult(undefined);
    };
    followHash();
    window.addEventListener("hashchange",followHash);
    window.addEventListener("popstate",followHash);
    return ()=>{
      window.removeEventListener("hashchange",followHash);
      window.removeEventListener("popstate",followHash);
    };
  },[]);
  useEffect(()=>{
    if(!focusRequest || completedFocus.current===focusRequest || (busy && focusRequest.id!=="planner-heading")) return;
    const target=document.getElementById(focusRequest.id);
    if(!target) return;
    for(let details=target.closest("details");details;details=details.parentElement?.closest("details") ?? null) details.open=true;
    target.focus({preventScroll:true});
    if(focusRequest.id==="planner-heading")window.scrollTo(0,0);
    else target.scrollIntoView({block:"center"});
    completedFocus.current=focusRequest;
  },[busy,focusRequest]);

  function navigate(next:PlannerPane, target="planner-heading") {
    setPane(next);
    if(next!=="route")setSavedResult(undefined);
    if(window.location.hash!==`#${next}`)window.history.pushState(null,"",`#${next}`);
    setFocusRequest({id:target});
  }
  function invalid(message:string, next:PlannerPane, target?:string):never {
    setInvalidField(target);
    navigate(next,target);
    throw new Error(message);
  }

  useEffect(()=>{setSelectedLodging(undefined);setSelectedQuote(undefined);if(selectedQuote?.choice.apply_base_estimate)setCostDraft(old=>({...old,lodging:""}));},[lodgingContext]);
  useEffect(()=>{setSelectedFlight(undefined);},[lodgingContext]);
  useEffect(() => { const stored = localStorage.getItem(`travel-group-${account.id}`); if (stored) setLoadId(stored); }, [account.id]);
  useEffect(()=>{let active=true;Promise.all([api<Group[]>("/groups"),api<Trip[]>("/trips"),api<SavedTraveller[]>("/travellers")]).then(([groups,history,profiles])=>{if(active){setSavedGroups(groups);setTrips(history);setTravellers(profiles);}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Не удалось загрузить личный кабинет");});return ()=>{active=false;};},[account.id]);
  useEffect(() => {let active=true;api<Record<string,PaceSettings>>("/planning/pace-profiles").then(profiles=>{if(active)setPaceProfiles(profiles);}).catch(()=>{});return ()=>{active=false;};}, []);
  useEffect(() => {let active=true;api<DestinationInfo[]>("/destinations").then(cities=>{if(active)setDestinations(cities);}).catch(()=>{});return ()=>{active=false;};}, []);
  function changeMember(index: number, patch: Partial<Draft>) {setMembers(ms => ms.map((m,i) => i===index ? {...m,...patch} : m));}
  function changeDate(value: string) {
    if (value === date) return;
    setDate(value); setChoices({});
    if (destination !== "Demo City") {setPois([]); setCatalogKey("");setCatalogSnapshot(undefined);}
  }
  function changeEndDate(value: string) {
    if (value === endDate) return;
    setEndDate(value); setChoices({});
    if (destination !== "Demo City") {setPois([]); setCatalogKey("");setCatalogSnapshot(undefined);}
  }
  async function task(label: string, action: () => Promise<void>) {
    if (busy) return; setBusy(label); setError(""); setNotice(""); setInvalidField(undefined);
    try {await action();} catch(e) {setError(e instanceof Error ? e.message : "Не удалось выполнить запрос");} finally {setBusy("");}
  }
  async function loadPeriodCatalog(force=false) {
    const context={destination,date,endDate};
    const loaded=await ensurePeriodCatalog(context,{key:catalogKey,pois,snapshot:catalogSnapshot},
      path=>api<CatalogResponse>(path),force);
    setPois(loaded.pois);setCatalogSnapshot(loaded.snapshot);setCatalogKey(loaded.key);
    return loaded;
  }
  async function saveGroup() {
    if (!name.trim() || members.some(m=>!m.name.trim())) throw new Error("Введите название группы и имена всех участников.");
    const ages=members.map(m=>ageProfile(m.age_profile));
    let id = gid;
    if (!id) {
      const group = await api<Group>("/groups","POST",{name:name.trim()});
      id=group.id; setGid(id); setLoadId(String(id)); localStorage.setItem(`travel-group-${account.id}`,String(id));
    }
    for (let i=0;i<members.length;i++) {
      const m = {...members[i]};
      if (!m.userId) {const user = await api<{id:number}>("/users","POST",{name:m.name.trim()}); m.userId=user.id; changeMember(i,{userId:user.id});}
      if (!m.joined) {await api(`/groups/${id}/members`,"POST",{user_id:m.userId}); m.joined=true; changeMember(i,{joined:true});}
      await api(`/groups/${id}/members/${m.userId}/preferences`,"PUT",{interests:m.interests});
      await api(`/groups/${id}/members/${m.userId}/travel-profile`,"PUT",m.travel_profile || emptyProfile);
      await api(`/groups/${id}/members/${m.userId}/age-profile`,"PUT",ages[i]);
      const saved=await api<SavedTraveller>(m.profileId?`/travellers/${m.profileId}`:"/travellers",m.profileId?"PUT":"POST",{name:m.name,interests:m.interests,travel_profile:m.travel_profile||emptyProfile,age_profile:ages[i]});
      changeMember(i,{profileId:saved.id});
      await api(`/users/${m.userId}/saved-profile`,"PUT",{profile_id:saved.id});
    }
    setTravellers(await api<SavedTraveller[]>("/travellers"));
    setSavedGroups(await api<Group[]>("/groups"));
    return id;
  }
  async function loadGroup(targetId?:number) {
    const id=targetId??Number(loadId); if (!Number.isInteger(id) || id<=0) throw new Error("Укажите положительный ID группы.");
    const group = await api<Group>(`/groups/${id}`);
    setGid(id); setName(group.name); setMembers(group.members.map(m=>({key:key.current++,name:m.name,userId:m.user_id,profileId:m.saved_traveller_id??undefined,joined:true,interests:m.interests,travel_profile:m.travel_profile,age_profile:m.age_profile})));
    setLoadId(String(id)); setDraftResult(undefined); setSavedResult(undefined); setSemanticQuery(""); pendingTrip.current=undefined;
    localStorage.setItem(`travel-group-${account.id}`,String(id)); setNotice(`Группа №${id} загружена`);
  }
  function chooseTraveller(index:number,profile:SavedTraveller) {
    changeMember(index,reuseTraveller(profile));
    setNotice(profile.age_profile.age_on_start!==null?"Профиль заполнен. Возраст числом относится к прошлой поездке — укажите возраст на новую дату.":"Профиль заполнен. Проверьте данные участника перед расчётом.");
  }
  function newGroup() {
    setGid(undefined);setLoadId("");setName("Наше путешествие");setMembers([{key:key.current++,name:"",interests:{history:0.5,nature:0.5,food:0.5,art:0.5}}]);
    setDraftResult(undefined);setSavedResult(undefined);setSemanticQuery("");setVisaPreview(undefined);pendingTrip.current=undefined;
    setNotice("Новая группа. Можно выбрать участников из сохранённых профилей.");
  }
  function changeCosts(value:CostDraft) {
    setCostDraft(value);
    if(selectedQuote?.choice.apply_base_estimate) {
      let typed:number|null=null;
      try {typed=amount(value.lodging,"жильё",true);} catch {}
      if(typed!==selectedQuote.rate.estimated_base_total)setSelectedQuote({...selectedQuote,choice:{...selectedQuote.choice,apply_base_estimate:false}});
    }
  }
  function chooseFlight(value:PickedFlight|undefined) {
    setSelectedFlight(value);
    if(value)setCostDraft(old=>({...old,budgetEnabled:true}));
  }
  function chooseQuote(picked:PickedQuote|undefined,estimate?:number) {
    setSelectedQuote(picked);
    if(!picked&&selectedQuote?.choice.apply_base_estimate)setCostDraft(old=>({...old,lodging:""}));
    if(picked) {
      setSelectedLodging(undefined);
      setCostDraft(old=>({...old,budgetEnabled:true,...(estimate!==undefined?{lodging:(estimate/100).toFixed(2)}:{})}));
    }
  }
  function chooseDirectory(value:SelectedLodging|undefined) {
    setSelectedLodging(value);
    if(value) {
      setSelectedQuote(undefined);
      setCostDraft(old=>({...old,budgetEnabled:true,...(selectedQuote?.choice.apply_base_estimate?{lodging:""}:{})}));
    }
  }
  async function calculate() {
    if (!members.length) invalid("Добавьте хотя бы одного участника.","people");
    if (!name.trim()) invalid("Введите название группы.","people","planner-group");
    const unnamed=members.find(m=>!m.name.trim());
    if(unnamed) invalid("Введите имена всех участников.","people",`planner-member-${unnamed.key}`);
    if (algorithm==="cp-sat" && (!solverLimit.trim() || !Number.isFinite(Number(solverLimit)) || Number(solverLimit)<0.05 || Number(solverLimit)>30)) invalid("Лимит CP-SAT должен быть от 0,05 до 30 секунд.","trip","planner-solver-limit");
    try {periodCatalogKey({destination,date,endDate});}
    catch(e) {if(e instanceof Error) invalid(e.message,"trip",date && endDate ? "planner-end-date" : "planner-date"); throw e;}
    if (pendingConstraints.length) {
      setWishView("catalog");
      invalid("Сначала сопоставьте обязательные и исключённые места из текста с каталогом или явно уберите условие.","wishes");
    }
    if (!Number.isFinite(Number(budget)) || Number(budget)<0 || Number(budget)>10000000 || !budget.trim()) invalid("Проверьте бюджет группы.","trip","planner-budget");
    if (!start || !end || minutes(start)>=minutes(end)) invalid("Окончание дня должно быть позже начала.","trip",start ? "planner-day-end" : "planner-day-start");
    if (endDate && (!date || endDate<date || (Date.parse(endDate)-Date.parse(date))/86400000>13)) invalid("Период должен содержать от 1 до 14 дней.","trip",date ? "planner-end-date" : "planner-date");
    if ((selectedLodging || selectedQuote) && !costDraft.budgetEnabled) invalid("Для выбранного проживания включите бюджет всей поездки.","budget");
    if(selectedQuote && Date.parse(selectedQuote.observation.expires_at)<=Date.now()) {
      setServiceView("hotel");
      invalid("Предложение Xotelo истекло. Загрузите цены снова или выберите ручной каталог.","services");
    }
    if(selectedFlight) {
      try {requireSelectedFlightBudget(costDraft);}
      catch(e) {if(e instanceof Error){setServiceView("flight");invalid(e.message,"services");} throw e;}
      if(Date.parse(selectedFlight.observation.expires_at)<=Date.now()) {
        setServiceView("flight");
        invalid("Срок выбора перелёта истёк. Повторите поиск.","services");
      }
    }
    let costs:ReturnType<typeof costPayload>;
    try {costs=costPayload(costDraft,destination);}
    catch(e) {if(e instanceof Error) invalid(e.message,"budget"); throw e;}
    if(destination!=="Demo City")await loadPeriodCatalog();
    const id = await saveGroup();
    const payload={...costs,flight_plan:selectedFlight?.choice||null,lodging_quote:selectedQuote?.choice || null,lodging_plan:selectedLodging?.plan || null,destination, purpose, pace, travel_date:date || null, end_date:endDate || null, semantic_query:destination!=="Demo City" && semanticQuery?semanticQuery:null, budget:Math.round(Number(budget)*100), start:minutes(start), end:minutes(end),
      mandatory:Object.keys(choices).filter(k=>choices[k]==="mandatory"), excluded:Object.keys(choices).filter(k=>choices[k]==="excluded")};
    const signature=JSON.stringify({id,payload,members:members.map(m=>({interests:m.interests,profile:m.travel_profile || emptyProfile,age_profile:ageProfile(m.age_profile)}))});
    let trip = pendingTrip.current?.signature===signature ? pendingTrip.current.trip : undefined;
    if (!trip) {trip = await api<Trip>(`/groups/${id}/trips`,"POST",payload); pendingTrip.current={signature,trip}; setTrips(old=>[...old,trip!]);}
    const data = await api<RouteSet>(`/trips/${trip.id}/route-sets?algorithm=${algorithm}${algorithm==="cp-sat"?`&time_limit_seconds=${Number(solverLimit)}`:""}`,"POST");
    setDraftResult({trip,comparison:data,route:data.options[0],draftKey});
    setSavedResult(undefined);
    setResultView("map");
    navigate("route");
    pendingTrip.current=undefined;
  }
  async function applyParsed(parsed: ParseOutput) {
    const d=parsed.draft;
    if (parsed.questions.length || !d.destination || parsed.group_budget===null || !d.travel_date) throw new Error("Сначала уточните недостающие параметры.");
    if (gid && d.participants.some(p=>!members.some(m=>normalized(m.name)===normalized(p.name)))) throw new Error("Имена в тексте отличаются от состава сохранённой группы. Укажите текущих участников или создайте новую группу.");
    let catalog=demoPois;
    let snapshot:CatalogSnapshot|undefined;
    if (d.destination!=="Demo City") {
      const response=await api<CatalogResponse>(`/destinations/${d.destination}/pois?travel_date=${d.travel_date}${d.end_date?`&end_date=${d.end_date}`:""}`);
      catalog=response.pois;snapshot=response.catalog_snapshot;
    }
    setSemanticQuery("");
    const nextChoices:Record<string,string>={}, unresolved:PendingConstraint[]=[];
    const aliases:Record<string,string>={"музей":"museum","парк":"park","рынок":"market"};
    for (const kind of ["mandatory","excluded"] as const) for (const [index,placeName] of (kind==="mandatory"?d.mandatory_names:d.excluded_names).entries()) {
      const query=normalized(placeName);
      const matches=catalog.filter(p=>(kind==="excluded" || p.eligible) && (p.id===placeName || normalized(p.name)===query || aliases[query]===p.id || (query.length>=4 && normalized(p.name).includes(query))));
      if (matches.length===1) {
        const id=matches[0].id;
        if (nextChoices[id] && nextChoices[id]!==kind) throw new Error(`Место «${matches[0].name}» одновременно обязательно и исключено. Уточните текст.`);
        nextChoices[id]=kind;
      } else unresolved.push({key:`${kind}:${index}:${placeName}`,name:placeName,kind});
    }
    if (!gid && d.participants.length) setMembers(d.participants.map(p=>({key:key.current++,name:p.name,interests:{history:0.5,nature:0.5,food:0.5,art:0.5,...d.common_interests,...p.interests}})));
    else setMembers(ms=>ms.map(m=>({...m,interests:{...m.interests,...d.common_interests,...d.participants.find(p=>normalized(p.name)===normalized(m.name))?.interests}})));
    setSelectedLodging(undefined);setCostDraft(defaultCostDraft());setDestination(d.destination);setDate(d.travel_date);setEndDate(d.end_date || "");setBudget(String(parsed.group_budget/100));
    if (d.start!==null) setStart(clock(d.start));
    if (d.end!==null) setEnd(clock(d.end));
    setPois(catalog);setCatalogKey(d.destination!=="Demo City"?`${d.destination}:${d.travel_date}:${d.end_date || d.travel_date}`:"Demo City");
    setCatalogSnapshot(snapshot);
    setChoices(nextChoices);setPendingConstraints(unresolved);pendingTrip.current=undefined;
    if(unresolved.length) {
      setWishView("catalog");
      navigate("wishes");
    }
    setNotice(unresolved.length?"Параметры заполнены. Сопоставьте оставшиеся названия мест с каталогом.":"Параметры заполнены. Проверьте форму перед расчётом маршрута.");
  }
  async function showTrip(trip: Trip) {
    const [routes,sets]=await Promise.all([api<Route[]>(`/trips/${trip.id}/routes`),api<RouteSet[]>(`/trips/${trip.id}/route-sets`)]);
    const lastSet=sets[sets.length-1], lastRoute=routes[routes.length-1];
    const useSet=lastSet && (!lastRoute || lastRoute.route_set_id===lastSet.id || new Date(lastSet.created_at)>=new Date(lastRoute.created_at));
    if(!useSet && !lastRoute) {setNotice("В запросе ещё нет сохранённых маршрутов. Повторите расчёт с нужными параметрами."); return;}
    setSavedResult(useSet ? {trip,comparison:lastSet,route:lastSet.options[0]} : {trip,route:lastRoute});
    setResultView("map");
    navigate("route");
  }
  function primaryAction() {
    if(savedResult)navigate("trip");
    else if(pane==="route" && draftResult && !stale && draftResult.route)navigate("trip");
    else if(pane!=="route" && draftResult && !stale)navigate("route");
    else void task("Собираем маршрут…",calculate);
  }
  const displayed=savedResult ?? draftResult;
  const shown=displayed?.route ? {route:displayed.route,trip:displayed.trip} : undefined;
  const updateDisplayed=savedResult ? setSavedResult : setDraftResult;
  function rememberExplanation(routeId:number, value:Explanation) {
    updateDisplayed(old=>old ? {
      ...old,
      route:old.route?.id===routeId ? {...old.route,explanation:value} : old.route,
      comparison:old.comparison ? {...old.comparison,options:old.comparison.options.map(route=>route.id===routeId ? {...route,explanation:value} : route)} : undefined,
    } : old);
  }
  const summaryCity=destinationName(savedResult?.trip.destination ?? destination);
  const summaryStart=savedResult ? savedResult.trip.travel_date : date;
  const summaryEnd=savedResult ? savedResult.trip.end_date : endDate;
  const summaryAmount=savedResult?.trip.budget ?? (budget.trim()&&Number.isFinite(Number(budget)) ? Math.round(Number(budget)*100) : null);
  const summaryBudget=summaryAmount===null ? "Не указан" : money(summaryAmount);
  const wholeBudget=savedResult ? !!savedResult.trip.budget_settings : costDraft.budgetEnabled;
  const budgetLabel=costDraft.budgetEnabled ? "Общий бюджет поездки на группу, EUR" : "Бюджет на посещения и питание, EUR";
  const actionLabel=savedResult ? "Вернуться к планированию" : stale || (pane==="route" && draftResult && !draftResult.route) ? "Пересчитать маршрут" : draftResult ? (pane==="route" ? "Изменить параметры" : "Посмотреть маршрут") : "Построить маршрут";

  return <main className="planner-workspace" onInput={()=>{if(invalidField)setInvalidField(undefined);}}>
    <header className="planner-header">
      <a className="planner-logo" href="#trip" onClick={event=>{
        if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
        event.preventDefault();navigate("trip");
      }}>попутно<span className="planner-logo-arrow" aria-hidden="true">↗</span></a>
      <div className="planner-header-tools">
        <ThemeSwitcher/>
        <details className="planner-account">
          <summary className="secondary">Аккаунт</summary>
          <div className="planner-account-menu">
            <strong>{account.name}</strong><small>{account.email}</small>
            <button type="button" className="text-button" disabled={!!busy} onClick={()=>task("Выходим…",onLogout)}>Выйти</button>
          </div>
        </details>
      </div>
    </header>

    <div className="planner-board">
      <PlannerNav active={pane} count={trips.length} onOpen={navigate}/>
      <div className="planner-editor">
        <h1 id="planner-heading" tabIndex={-1}>{plannerHeading(pane)}</h1>
        {error && <div role="alert" id="planner-error" className="message error">{error}</div>}
        {notice && <div role="status" className="message">{notice}</div>}

        <section hidden={pane!=="trip"} aria-label="Параметры поездки">
          <fieldset disabled={!!busy} className="card planner-trip-fields">
            <legend>Основные параметры</legend>
            <label>Куда отправимся<select value={destination} onChange={e=>{
              const value=e.target.value;
              setDestination(value);setSemanticQuery("");setPoiFilter("");setCatalogSnapshot(undefined);setChoices({});
              setPois(value==="Demo City" ? demoPois : []);setCatalogKey(value==="Demo City" ? "Demo City" : "");
            }}>{destinations.map(city=><option key={city.id} value={city.id}>{city.name} · {city.synthetic ? "без сети" : city.country_name || "Португалия"}</option>)}</select></label>
            <div className="two">
              <label>Начало поездки<input id="planner-date" type="date" value={date} aria-invalid={invalidField==="planner-date"} onChange={e=>changeDate(e.target.value)} onInput={e=>changeDate(e.currentTarget.value)}/></label>
              <label>Конец поездки<input id="planner-end-date" type="date" min={date || undefined} value={endDate} aria-invalid={invalidField==="planner-end-date"} onChange={e=>changeEndDate(e.target.value)} onInput={e=>changeEndDate(e.currentTarget.value)}/></label>
            </div>
            <p className="hint">До 14 дней. Для однодневной поездки достаточно даты начала.</p>
            <label className="planner-budget-quick">{budgetLabel}<input id="planner-budget" type="number" min="0" max="10000000" step="0.01" value={budget} aria-invalid={invalidField==="planner-budget"} onChange={e=>setBudget(e.target.value)}/></label>
            <div className="planner-shortcuts">
              <a href="#people" onClick={e=>{e.preventDefault();navigate("people");}}>Участники · {members.length}</a>
              <a href="#wishes" onClick={e=>{e.preventDefault();setWishView("text");navigate("wishes","trip-text-request");}}>Ввести поездку текстом</a>
            </div>
          </fieldset>
          <div className="planner-panel-grid">
            <fieldset disabled={!!busy} className="card">
              <legend>Ритм поездки</legend>
              <label>Темп поездки<select value={pace} onChange={e=>setPace(e.target.value as PaceMode)}>{(["relaxed","balanced","intensive","unrestricted"] as PaceMode[]).map(mode=><option key={mode} value={mode}>{paceNames[mode]}</option>)}</select></label>
              {paceProfiles[pace] && <p className="hint">До {paceProfiles[pace]!.max_visits} {costDraft.mealsEnabled && destination!=="Demo City" ? "достопримечательностей" : "мест"} и {paceProfiles[pace]!.max_active_minutes} мин нагрузки в день. Между посещениями минимум {paceProfiles[pace]!.break_minutes} мин перерыва. Ожидание открытия считается отдельно.</p>}
              <div className="two">
                <label>Начало дня<input id="planner-day-start" type="time" value={start} aria-invalid={invalidField==="planner-day-start"} onChange={e=>setStart(e.target.value)}/></label>
                <label>Окончание дня<input id="planner-day-end" type="time" value={end} aria-invalid={invalidField==="planner-day-end"} onChange={e=>setEnd(e.target.value)}/></label>
              </div>
            </fieldset>
            <details className="card planner-advanced">
              <summary>Настройки расчёта</summary>
              <fieldset disabled={!!busy}>
                <label>Алгоритм<select value={algorithm} onChange={e=>setAlgorithm(e.target.value)}>
                  <option value="beam">Beam search</option><option value="greedy">Greedy</option><option value="cp-sat">CP-SAT · OR-Tools</option>
                </select></label>
                {algorithm==="cp-sat" && <>
                  <label>Лимит CP-SAT на набор, с<input id="planner-solver-limit" type="number" min="0.05" max="30" step="0.05" value={solverLimit} aria-invalid={invalidField==="planner-solver-limit"} onChange={e=>setSolverLimit(e.target.value)}/></label>
                  <p className="hint">Общий бюджет времени поиска вариантов. Загрузка данных и подготовка могут добавить время. На сложной задаче оптимум может остаться недоказанным.</p>
                </>}
              </fieldset>
            </details>
          </div>
        </section>

        <section hidden={pane!=="people"} aria-label="Участники и интересы">
          <fieldset disabled={!!busy} className="card"><legend>Состав группы</legend>
          <div className="card-top"><label>Название группы<input id="planner-group" aria-invalid={invalidField==="planner-group"} value={name} maxLength={100} disabled={!!gid} onChange={e=>setName(e.target.value)} /></label>{gid && <span className="badge">Группа №{gid}</span>}<button type="button" className="text-button" onClick={newGroup}>Новая группа</button></div>
          <div className="planner-members">{members.map((m,i)=><div className="member" key={m.key}>
            <div className="member-heading"><span className="avatar">{i+1}</span><label className="member-name"><span className="sr-only">Имя участника {i+1}</span><input id={`planner-member-${m.key}`} aria-invalid={invalidField===`planner-member-${m.key}`} placeholder={`Имя участника ${i+1}`} value={m.name} disabled={!!m.userId} maxLength={100} onChange={e=>changeMember(i,{name:e.target.value})}/></label>{!m.userId && <button type="button" className="text-button" aria-label={`Удалить участника ${i+1}`} onClick={()=>setMembers(ms=>ms.filter(x=>x.key!==m.key))}>×</button>}</div>
            {!m.userId&&!m.profileId&&m.name.trim()&&<div className="traveller-suggestions" aria-label={`Сохранённые участники ${i+1}`}>{travellers.filter(p=>normalized(p.name).includes(normalized(m.name))).slice(0,5).map(p=><button type="button" className="secondary" key={p.id} onClick={()=>chooseTraveller(i,p)}>{p.name} <small>Заполнить сохранённые данные</small></button>)}</div>}
            {m.profileId&&!m.userId&&<p className="hint">Данные из сохранённого профиля. <button type="button" className="text-button" onClick={()=>changeMember(i,{profileId:undefined})}>Отвязать профиль</button></p>}
            <div className="interests">{categories.map(([id,label])=><label key={id}>{label}<output>{Math.round((m.interests[id] || 0)*100)}%</output><input type="range" aria-label={`${label}, участник ${i+1}`} min="0" max="1" step="0.1" value={m.interests[id] || 0} onChange={e=>changeMember(i,{interests:{...m.interests,[id]:Number(e.target.value)}})} /></label>)}</div>
            <TravelDocuments profile={m.travel_profile} index={i} onChange={travel_profile=>changeMember(i,{travel_profile})}/>
            <MemberAge key={`${m.key}:${m.profileId??"new"}`} value={m.age_profile} index={i} onChange={age_profile=>changeMember(i,{age_profile})}/>
          </div>)}</div>
          <div className="actions"><button type="button" className="secondary" disabled={members.length>=6} onClick={()=>setMembers(ms=>[...ms,{key:key.current++,name:"",interests:{history:0.5,nature:0.5,food:0.5,art:0.5}}])}>＋ Участник</button><button className="text-button" onClick={()=>task("Сохраняем группу…",async()=>{const id=await saveGroup();setNotice(`Группа №${id} и предпочтения сохранены`);})}>Сохранить группу</button><small>{members.length} / 6</small></div>
          <details className="load"><summary>Продолжить с существующей группой</summary><div className="actions"><label>ID группы<input type="number" min="1" value={loadId} onChange={e=>setLoadId(e.target.value)}/></label><button className="secondary" onClick={()=>task("Загружаем группу…",loadGroup)}>Загрузить</button></div></details>
          {!!savedGroups.length&&<details className="load"><summary>Мои группы · {savedGroups.length}</summary><div className="saved-list">{savedGroups.map(g=><button type="button" className="secondary" key={g.id} onClick={()=>task("Загружаем группу…",()=>loadGroup(g.id))}>{g.name} <small>№{g.id} · участников: {g.members.length}</small></button>)}</div></details>}
          {!!travellers.length&&<details className="load"><summary>Сохранённые участники · {travellers.length}</summary><p className="hint">Профили сохраняются вместе с группой. Обновление профиля не меняет прежние поездки.</p><div className="saved-list">{travellers.map(p=><div key={p.id}><span>{p.name}</span><button type="button" className="text-button" onClick={()=>task("Удаляем профиль…",async()=>{await api(`/travellers/${p.id}`,"DELETE");setTravellers(old=>old.filter(x=>x.id!==p.id));setMembers(old=>old.map(m=>m.profileId===p.id?{...m,profileId:undefined}:m));})}>Забыть</button></div>)}</div></details>}
          </fieldset>
        </section>

        <section hidden={pane!=="wishes"} aria-label="Пожелания и места">
          <PlannerViews label="Пожелания" views={destination==="Demo City" ? [wishesViews[0],wishesViews[2]] : wishesViews} current={wishView==="ideas"&&destination==="Demo City" ? "text" : wishView} onSelect={setWishView}/>
          <div hidden={wishView!=="text" && (wishView!=="ideas" || destination!=="Demo City")}>
            <TextRequest disabled={!!busy} memberNames={members.map(m=>m.name.trim()).filter(Boolean)} onBusy={setBusy} onApply={applyParsed}/>
          </div>
          {destination!=="Demo City" && <div hidden={wishView!=="ideas"}>
            <SemanticInterests key={destination} destination={destination} date={date} endDate={endDate} disabled={!!busy} members={members} selected={semanticQuery} onBusy={setBusy} onClear={()=>setSemanticQuery("")} onApply={(query,category,target)=>{setSemanticQuery(query);setMembers(ms=>ms.map(m=>target==="all" || String(m.key)===target?{...m,interests:{...m.interests,[category]:1}}:m));setNotice("Интерес применён. Проверьте веса участников перед расчётом.");}}/>
          </div>}
          <div hidden={wishView!=="catalog"}>
            <fieldset disabled={!!busy} className="card"><legend>Каталог мест</legend>
          <p className="hint">{destination!=="Demo City"?`Португалия · ${destinationName(destination)}. Старт — ${destinationInfo?.origin?.name || "точка города"}. Автомобильные переезды по доступным дорогам. Один город на поездку. Билеты рассчитываются по возрасту каждого участника; при непроверенной льготе используется обычный тариф. Питание — указанные заказы. Оценки жилья и транспорта учитываются отдельно, если заданы. Прочее питание, дополнения и неподтверждённые скидки не включены в стоимость остановок. Бронирование и доступность билетов не подтверждаются. Время — местное.`:"Синтетические музей, рынок и парк для проверки сценария. Бюджет учитывает входные билеты на всех участников."}</p>
          {destination!=="Demo City" && <><button type="button" className="secondary" onClick={()=>task("Загружаем каталог…",async()=>{const c=await loadPeriodCatalog(true);setNotice(`Найдено ${c.pois.length} мест, подходят для расчёта: ${c.pois.filter(p=>p.eligible).length}`);})}>Загрузить места на период</button><p className="hint">Можно посмотреть места заранее. При построении маршрута каталог для выбранных дат загрузится автоматически.</p></>}
          {destination!=="Demo City" && <CatalogStatus snapshot={catalogSnapshot}/>}
          {!!pois.length && <details className="places"><summary>Места и ограничения <span>{pois.filter(p=>p.eligible).length} доступны</span></summary><label>Поиск места<input value={poiFilter} onChange={e=>setPoiFilter(e.target.value)} placeholder="Название музея или парка"/></label><label className="planner-catalog-filter"><input type="checkbox" checked={onlyEligible} onChange={e=>setOnlyEligible(e.target.checked)}/> Только доступные на выбранные даты</label><p className="hint">Показано {visiblePois.length} из {pois.length}. Неизвестные цены и часы исключают место из расчёта.</p>{visiblePois.map(p=><div className="poi" key={p.id}><div><b>{p.name}</b><PoiFacts poi={p} sources/>{p.eligible && p.available_dates && <small>Открыто: {p.available_dates.join(", ")}</small>}{!p.eligible && <small>{p.issues.map(x=>issueNames[x]||x).join(" · ")}</small>}</div><select aria-label={`Ограничение: ${p.name}`} value={choices[p.id]||"optional"} onChange={e=>setChoices(c=>({...c,[p.id]:e.target.value}))}><option value="optional">По желанию</option><option value="mandatory" disabled={!p.eligible}>Обязательно</option><option value="excluded">Исключить</option></select></div>)}</details>}
          {!!pendingConstraints.length && <div className="message"><b>Уточните места из текста</b>{pendingConstraints.map(item=><div className="pending-place" key={item.key}><label>{item.kind==="mandatory"?"Обязательно":"Исключить"}: {item.name}<select aria-label={`Сопоставить: ${item.name}`} value="" onChange={e=>{const id=e.target.value;if (!id) return;if(choices[id] && choices[id]!==item.kind){setError("Место уже имеет противоположное ограничение. Сначала измените его в каталоге.");return;}setChoices(c=>({...c,[id]:item.kind}));setPendingConstraints(old=>old.filter(p=>p.key!==item.key));}}><option value="">Выберите место из каталога</option>{pois.filter(p=>item.kind==="excluded" || p.eligible).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button className="text-button" type="button" onClick={()=>setPendingConstraints(old=>old.filter(p=>p.key!==item.key))}>Убрать условие</button></div>)}</div>}
            </fieldset>
          </div>
        </section>

        <section hidden={pane!=="budget"} aria-label="Бюджет и питание">
          <fieldset disabled={!!busy} className="card"><legend>Лимит расходов</legend>
            <label>{budgetLabel}<input type="number" min="0" max="10000000" step="0.01" value={budget} onChange={e=>setBudget(e.target.value)}/></label>
          </fieldset>
          <fieldset disabled={!!busy} className="card" aria-label="Расходы и питание">
            <TripCostForm value={costDraft} onChange={changeCosts} destination={destination} budget={budget}/>
          </fieldset>
        </section>

        <section hidden={pane!=="services"} aria-label="Перелёты, отели и документы">
          <PlannerViews label="Сервисы поездки" views={serviceViews} current={serviceView} onSelect={setServiceView}/>
          <fieldset hidden={serviceView!=="flight"} disabled={!!busy} className="card" aria-label="Перелёты">
            {destination==="Demo City" && <p className="hint">Для поиска перелётов выберите город Португалии.</p>}
            <FlightSearch key={`flights:${lodgingContext}`} destination={destination} first={date} last={endDate||date} disabled={!!busy} ensureGroup={saveGroup} value={selectedFlight} estimate={costDraft.flights} budgetEnabled={costDraft.budgetEnabled} participantCount={members.length} onEstimateChange={flights=>setCostDraft(old=>({...old,flights,budgetEnabled:true}))} onBusy={setBusy} onChoose={chooseFlight}/>
          </fieldset>
          <fieldset hidden={serviceView!=="hotel"} disabled={!!busy} className="card" aria-label="Проживание">
            {destination==="Demo City" && <p className="hint">Для поиска жилья выберите город Португалии.</p>}
            <XoteloSearch key={`xotelo:${lodgingContext}`} destination={destination} first={date} last={endDate || date} agesKnown={members.length>0&&members.every(m=>m.age_profile?.age_on_start!=null || !!m.age_profile?.birth_date)} disabled={!!busy} ensureGroup={saveGroup} value={selectedQuote} onBusy={setBusy} onChoose={chooseQuote}/>
            <LodgingSearch key={lodgingContext} destination={destination} first={date} last={endDate || date} guestCount={members.length} value={selectedLodging} disabled={!!busy} onChange={chooseDirectory}/>
          </fieldset>
          <div hidden={serviceView!=="visa"}>
            {destination==="Demo City" ? <p className="card hint">Для проверки визовых условий выберите город Португалии.</p> :
              <fieldset disabled={!!busy} className="card"><legend>Визовые условия</legend>
                {destination!=="Demo City" && <div className="visa-preview"><label>Цель въезда<select value={purpose} onChange={e=>setPurpose(e.target.value)}><option value="tourism">Туризм</option><option value="other">Иная цель</option><option value="unknown">Не уточнена</option></select></label><p className="hint">Визовый справочник: семь гражданств, краткосрочный туризм в Португалии. Документы заполняются у каждого участника.</p><button className="secondary" disabled={!members.length} onClick={()=>task("Проверяем визовые условия…",async()=>{if(members.some(m=>!m.name.trim())) throw new Error("Введите имена участников.");const report=await api<VisaData>("/visa-check","POST",visaInput);setVisaPreview({signature:visaSignature,report});})}>Проверить визовые условия</button>{visaPreview?.signature===visaSignature && <VisaReport report={visaPreview.report}/>}</div>}
              </fieldset>}
          </div>
        </section>

        <section hidden={pane!=="route"} aria-label="Ваш маршрут">
          {savedResult && <p className="message">Маршрут из истории.</p>}
          {stale && !savedResult && <p className="message planner-stale" role="status"><strong>Параметры изменились.</strong> Здесь показан результат по предыдущим условиям. Нажмите «Пересчитать маршрут», чтобы обновить его.</p>}
          {displayed?.comparison && <RouteComparison data={displayed.comparison} trip={displayed.trip} selectedId={shown?.route.id} names={demoPoiNames} reasonLabels={reasonNames} disabled={!!busy} onSelect={route=>updateDisplayed(old=>old ? {...old,route} : old)}/>}
          {shown && <PlannerRouteResult route={shown.route} trip={shown.trip} view={resultView} onView={setResultView} visible={pane==="route"} busy={!!busy} onBusy={setBusy} onGenerated={value=>rememberExplanation(shown.route.id,value)} reasonLabels={reasonNames} fallbackNames={demoPoiNames}/>}
          {!displayed && <div className="card"><h2>Маршрут ещё не построен</h2><p className="hint">Укажите параметры поездки и нажмите «Построить маршрут».</p></div>}
        </section>

        <section hidden={pane!=="my-trips"} aria-label="Сохранённые поездки" className="card history"><p className="hint">{trips.length?"Последние 200 запросов вашего аккаунта. Открывается последний расчёт со всеми вариантами.":"Здесь появятся поездки после первого расчёта."}</p>{[...trips].sort((a,b)=>b.id-a.id).map(t=><button key={t.id} disabled={!!busy} onClick={()=>task("Открываем маршрут…",()=>showTrip(t))}><span>№{t.id} · {destinationName(t.destination)}<small>{t.travel_date||"Без даты"}{t.end_date && t.end_date!==t.travel_date ? ` — ${t.end_date}` : ""} · {money(t.budget)} · группа №{t.group_id}</small></span><span>↗</span></button>)}</section>
      </div>

      <aside className="planner-summary" aria-label={savedResult ? "Сохранённая поездка" : "Сводка поездки"}>
        <div className="planner-ticket">
          <div className="planner-ticket-title">{savedResult ? "Поездка из истории" : "Ваша поездка"}<span aria-hidden="true">↗</span></div>
          <strong>{summaryCity}</strong>
          <small>{savedResult ? savedGroups.find(group=>group.id===savedResult.trip.group_id)?.name || `Группа №${savedResult.trip.group_id}` : name}</small>
          <dl>
            <dt>Даты</dt><dd>{summaryStart || "Не выбраны"}{summaryEnd && summaryEnd!==summaryStart ? ` — ${summaryEnd}` : ""}</dd>
            <dt>Участники</dt><dd>{savedResult?.trip.participants_snapshot.length ?? members.length}</dd>
            <dt>{wholeBudget ? "Общий бюджет" : "Посещения и питание"}</dt><dd>{summaryBudget}</dd>
          </dl>
          <div className="planner-action-bar">
            <p className="planner-mobile-context">{savedResult ? "Маршрут из истории" : stale ? "Параметры изменились" : summaryCity} · {summaryBudget}</p>
            <button type="button" className="primary" disabled={!!busy} onClick={primaryAction}><span>{busy || actionLabel}</span><span aria-hidden="true">→</span></button>
          </div>
        </div>
      </aside>
    </div>
  </main>;
}
