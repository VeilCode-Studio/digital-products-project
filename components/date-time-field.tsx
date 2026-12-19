"use client";
// A date and time picker in the admin's style: a button that reads like a field, a month calendar in a popover, and
// hour and minute pickers. Values are ISO strings (or null); the owner picks in their own time zone.
import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import "./date-time-field.css";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}` }));
const MINUTES = Array.from({ length: 12 }, (_, i) => ({ value: String(i * 5), label: String(i * 5).padStart(2, "0") }));

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
// The year only shows when it is not this year, so the field stays readable in a narrow column.
const label = (d: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" as const }) }).format(d)
  + ", " + new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(d);

/** The 42 days shown for a month, starting on the Monday on or before the 1st. */
function monthDays(year: number, month: number) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - lead + i));
}

export function DateTimeField({ value, onChange, placeholder, min, defaultTime = { hour: 9, minute: 0 }, presets = [], id, label: ariaLabel }: {
  value: string | null; onChange: (iso: string | null) => void; placeholder: string;
  /** Days before this are disabled (e.g. an end date before its start). */
  min?: string | null;
  /** The time a newly picked day gets when nothing was set. */
  defaultTime?: { hour: number; minute: number };
  presets?: { label: string; value: () => Date }[];
  id?: string; label: string;
}) {
  const current = value ? new Date(value) : null;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => { const d = current ?? new Date(); return { year: d.getFullYear(), month: d.getMonth() }; });
  const minDay = min ? startOfDay(new Date(min)) : null;
  const today = new Date();

  const set = (d: Date | null) => onChange(d ? d.toISOString() : null);
  const pickDay = (day: Date) => {
    const next = new Date(day);
    next.setHours(current ? current.getHours() : defaultTime.hour, current ? current.getMinutes() : defaultTime.minute, 0, 0);
    set(next);
  };
  const setTime = (hour: number | null, minute: number | null) => {
    const base = current ?? (() => { const d = new Date(); d.setHours(defaultTime.hour, defaultTime.minute, 0, 0); return d; })();
    const next = new Date(base);
    next.setHours(hour ?? base.getHours(), minute ?? base.getMinutes(), 0, 0);
    set(next);
  };
  const move = (delta: number) => setView((v) => { const d = new Date(v.year, v.month + delta, 1); return { year: d.getFullYear(), month: d.getMonth() }; });
  // Minutes not on a 5-minute step (from a template or "Now") still show in the picker.
  const minuteItems = current && current.getMinutes() % 5
    ? [...MINUTES, { value: String(current.getMinutes()), label: String(current.getMinutes()).padStart(2, "0") }].sort((a, b) => Number(a.value) - Number(b.value))
    : MINUTES;

  return (
    <div className="dtf">
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) { const d = current ?? new Date(); setView({ year: d.getFullYear(), month: d.getMonth() }); } }}>
        <PopoverTrigger id={id} className={`dtf-trigger${current ? "" : " is-empty"}`} aria-label={`${ariaLabel}: ${current ? label(current) : placeholder}`}>
          <CalendarDays size={16} aria-hidden="true" />
          <span>{current ? label(current) : placeholder}</span>
        </PopoverTrigger>
        <PopoverContent align="start" className="dtf-pop">
          <div className="dtf-head">
            <button type="button" className="dtf-nav" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft size={16} /></button>
            <strong>{new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(new Date(view.year, view.month, 1))}</strong>
            <button type="button" className="dtf-nav" aria-label="Next month" onClick={() => move(1)}><ChevronRight size={16} /></button>
          </div>
          <div className="dtf-grid" role="grid" aria-label="Choose a day">
            {WEEKDAYS.map((w) => <span key={w} className="dtf-weekday" role="columnheader">{w}</span>)}
            {monthDays(view.year, view.month).map((day) => {
              const disabled = !!minDay && day < minDay;
              const selected = !!current && sameDay(day, current);
              const cls = ["dtf-day", day.getMonth() !== view.month && "is-outside", sameDay(day, today) && "is-today", selected && "is-selected"].filter(Boolean).join(" ");
              return (
                <button key={day.toISOString()} type="button" role="gridcell" aria-selected={selected} disabled={disabled} className={cls}
                  aria-label={new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(day)}
                  onClick={() => pickDay(day)}>
                  {day.getDate()}
                </button>
              );
            })}
          </div>
          <div className="dtf-time">
            <span>Time</span>
            <Select items={HOURS} value={current ? String(current.getHours()) : null} onValueChange={(v) => { if (v !== null) setTime(Number(v), null); }}>
              <SelectTrigger aria-label="Hour" className="dtf-select"><SelectValue placeholder="Hour" /></SelectTrigger>
              <SelectContent alignItemWithTrigger={false} className="dtf-select-list">{HOURS.map((h) => <SelectItem key={h.value} value={h.value}>{h.label}</SelectItem>)}</SelectContent>
            </Select>
            <b aria-hidden="true">:</b>
            <Select items={minuteItems} value={current ? String(current.getMinutes()) : null} onValueChange={(v) => { if (v !== null) setTime(null, Number(v)); }}>
              <SelectTrigger aria-label="Minute" className="dtf-select"><SelectValue placeholder="Min" /></SelectTrigger>
              <SelectContent alignItemWithTrigger={false} className="dtf-select-list">{minuteItems.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="dtf-foot">
            {presets.map((p) => <button key={p.label} type="button" className="dtf-chip" onClick={() => { const d = p.value(); set(d); setView({ year: d.getFullYear(), month: d.getMonth() }); }}>{p.label}</button>)}
            <button type="button" className="dtf-done" onClick={() => setOpen(false)}>Done</button>
          </div>
        </PopoverContent>
      </Popover>
      {current && <button type="button" className="dtf-clear" aria-label={`Clear ${ariaLabel.toLowerCase()}`} onClick={() => set(null)}><X size={14} /></button>}
    </div>
  );
}
