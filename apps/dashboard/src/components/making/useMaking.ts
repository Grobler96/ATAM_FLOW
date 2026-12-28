import { useMemo } from 'react';
import { useView } from '../../data/store';
import { useRpcList } from '../../data/useRpcList';
import type { StepMinutesRow } from '../../lib/designTimes';
import { useInhouseOn } from '../ScopeBanner';
import { useReady } from '../ready/useDesigns';
import { garmentsOf, type Garments } from '../../lib/orderBoard';
import type { Design, Kind } from '../../lib/designs';
import { localDay, ymd, type TimeRow } from '../../lib/crew';
import { planDay, readJobs, startOf, type Job, type MakeMachine, type MakePlanRow } from '../../lib/making';
import type { OrderLineRow, QueueRow } from '../../data/types';

const kindFor = (method: string): Kind => (method === 'embroidery' ? 'emb' : 'print');
// The jobs for the day, with the garments and the design of each. Making today, My machine, the Wall screen and Pack and send all read the same thing.
export function useMaking() {
  const b = useReady(), queue = useView<QueueRow>('ui_production_queue'), times = useView<TimeRow>('ui_job_time'), machines = useView<MakeMachine>('ui_make_machines'), plans = useView<MakePlanRow>('ui_make_plans'), lines = useView<OrderLineRow>('ui_order_lines'), inhouse = useInhouseOn(), own = useRpcList<StepMinutesRow>('ui_step_minutes');
  const data = useMemo(() => {
    const L = new Map<string, OrderLineRow[]>(), D = new Map<string, Design[]>(); for (const l of lines.rows) L.set(l.order_id, [...(L.get(l.order_id) ?? []), l]); for (const d of b.designs) for (const o of d.orders) D.set(o.id, [...(D.get(o.id) ?? []), d]);
    const of = (order: string, method: string) => (D.get(order) ?? []).filter((d) => d.kind === kindFor(method)), today = ymd(new Date()), day = planDay(queue.rows, times.rows, today);
    const jobs = readJobs(queue.rows, times.rows, L, (o, m) => of(o, m).map((d) => d.key).sort().join('|'), day, new Map(own.rows.map((r) => [r.step_id, Number(r.minutes)]))), by = new Map(jobs.map((j) => [j.key, j]));
    const look = new Map(jobs.map((j) => { const all = j.steps.flatMap((s) => L.get(s.order_id) ?? []), mine = all.filter((l) => l.decoration_methods.includes(j.method)); return [j.key, { garments: garmentsOf(mine.length ? mine : all, true), designs: of(j.steps[0].order_id, j.method) }]; }));
    const mc = machines.rows.filter((m) => m.is_active || jobs.some((j) => j.machine === m.id)).sort((x, y) => (x.method_code === y.method_code ? y.heads - x.heads || x.name.localeCompare(y.name) : x.method_code === 'embroidery' ? -1 : y.method_code === 'embroidery' ? 1 : x.method_code.localeCompare(y.method_code)));
    return { jobs, by, look, machines: mc, today, day, start: startOf(jobs, day), plan: plans.rows.find((p) => localDay(p.day + 'T12:00:00') === day) ?? null };
  }, [queue.rows, times.rows, machines.rows, plans.rows, lines.rows, b.designs, own.rows]);
  return { ...data, board: b, inhouse, times: times.rows, loading: queue.loading || times.loading || machines.loading || plans.loading || lines.loading, error: queue.error ?? machines.error ?? plans.error ?? times.error };
}
export type Making = ReturnType<typeof useMaking>;
export interface Look { garments: Garments[]; designs: Design[] }
export const many = (n: number, name: string) => (n === 1 ? `1 ${name}` : /(shirt|polo|hoodie|jacket|cap|bag|vest|tee|beanie|apron|fleece|gilet|softshell|coat|tabard|sweater|jumper)$/i.test(name) ? `${n} ${name}s` : `${n} × ${name}`);
// "22 T-shirts": one style by its name, otherwise just how many garments.
export const jobWords = (j: Job, look: Look | undefined): string => { const g = look?.garments ?? []; return g.length === 1 ? many(j.n, g[0].name) : `${j.n} ${j.n === 1 ? 'garment' : 'garments'}`; };
export const placeWords = (look: Look | undefined): string => { const ds = look?.designs ?? [], areas = [...new Set(ds.map((d) => d.area).filter(Boolean))], d = ds[0]; return ds.length === 0 ? '' : areas.length > 1 ? areas.join(' and ') : `${areas[0] ?? 'Logo'}${d.width && d.height ? `, ${Math.round(d.width)} × ${Math.round(d.height)} mm` : ''}`; };
