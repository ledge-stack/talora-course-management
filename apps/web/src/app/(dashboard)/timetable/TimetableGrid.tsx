'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/Modals';
import { campusCalendarDay, campusTime, timetableDays, timetableDayMs, timetableWeekStart } from '@/lib/timetable-clock';
import PrintButton from './PrintButton';
import './timetable.css';

type ScheduleEvent = { id: string; title: string; location: string | null; offeringId: string; dayOfWeek: number; startTime: string; endTime: string };
type ScheduleUnit = { id: string; offeringId: string; code: string; title: string };
export default function TimetableGrid({ events: allEvents, canEdit = false, courseUnits = [], focusEvent, termDates, asOf, heading, viewLinks }: {
  events: ScheduleEvent[];
  canEdit?: boolean;
  courseUnits?: ScheduleUnit[];
  focusEvent?: string;
  termDates?: { start: string; end: string };
  asOf: string;
  heading: string;
  viewLinks: React.ReactNode;
}) {
  const router = useRouter();
  const [showModal, setShowModal] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [formData, setFormData] = useState({
    offeringId: courseUnits[0]?.offeringId || '',
    title: courseUnits[0] ? `${courseUnits[0].code} - ${courseUnits[0].title}` : '',
    location: '',
    dayOfWeek: 1,
    startTime: '08:00',
    endTime: '10:00'
  });

  const [courseFilter, setCourseFilter] = useState('');
  const [showWeekend, setShowWeekend] = useState(() => allEvents.some(event => event.dayOfWeek >= 6));
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [weekChoice, setWeekChoice] = useState<number | null>(null);
  const days = timetableDays.slice(0, showWeekend ? 7 : 5);
  const [clock, setClock] = useState(() => new Date(asOf));
  useEffect(() => {
    const updateClock = () => setClock(new Date());
    updateClock();
    const timer = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const today = clock ? campusCalendarDay(clock) : null;
  const start = termDates ? campusCalendarDay(new Date(termDates.start)) : null;
  const end = termDates ? campusCalendarDay(new Date(termDates.end)) : null;
  const referenceDay = today === null ? start : start !== null && today < start ? start : end !== null && today > end ? end : today;
  const week = weekChoice ?? (referenceDay === null ? null : timetableWeekStart(referenceDay));
  const isCurrentWeek = today !== null && week === timetableWeekStart(today);
  const todayInTerm = today !== null && (start === null || today >= start) && (end === null || today <= end);
  const fullWeekEvents = allEvents.filter(event => {
    if (week === null) return false;
    const date = week + (event.dayOfWeek - 1) * timetableDayMs;
    return (start === null || date >= start) && (end === null || date <= end);
  });
  const events = fullWeekEvents.filter(event => !courseFilter || event.offeringId === courseFilter);
  const selectedCourse = courseUnits.find(course => course.offeringId === courseFilter);
  const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  const dateLabel = (index: number) => week === null ? '' : dateFormat.format(week + index * timetableDayMs);
  const emptyMessage = selectedCourse ? `No classes scheduled for ${selectedCourse.code}` : 'No classes scheduled';

  // Parse time "HH:MM"
  const parseTime = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    return h + (m / 60);
  };

  const firstHour = Math.min(8, ...events.map((event: { startTime: string }) => Math.floor(parseTime(event.startTime))));
  const lastHour = Math.max(18, ...events.map((event: { endTime: string }) => Math.ceil(parseTime(event.endTime))));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => i + firstHour);

  const courseColors = [
    { bg: 'var(--course-0-bg)', border: 'var(--course-0-border)', text: 'var(--course-0-text)' },
    { bg: 'var(--course-1-bg)', border: 'var(--course-1-border)', text: 'var(--course-1-text)' },
    { bg: 'var(--course-2-bg)', border: 'var(--course-2-border)', text: 'var(--course-2-text)' },
    { bg: 'var(--course-3-bg)', border: 'var(--course-3-border)', text: 'var(--course-3-text)' },
    { bg: 'var(--course-4-bg)', border: 'var(--course-4-border)', text: 'var(--course-4-text)' },
    { bg: 'var(--course-5-bg)', border: 'var(--course-5-border)', text: 'var(--course-5-text)' },
  ];

  const getEventColors = (offeringId: string) => {
    let hash = 0;
    for (let i = 0; i < offeringId.length; i++) {
      hash = offeringId.charCodeAt(i) + ((hash << 5) - hash);
    }
    return courseColors[Math.abs(hash) % courseColors.length];
  };

  const getEventStyle = (event: ScheduleEvent) => {
    const startHour = parseTime(event.startTime);
    const endHour = parseTime(event.endTime);
    const duration = endHour - startHour;
    const topOffset = (startHour - firstHour) * 80;
    const height = duration * 80;
    
    return {
      position: 'absolute' as const,
      top: `${topOffset}px`,
      height: `${height}px`,
      left: '4px',
      right: '4px',
    };
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/timetable-events/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to delete event');
      }
      toast.success('Event deleted.');
      router.refresh();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete event');
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/timetable-events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'Failed to create event');
      }
      setShowModal(false);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create event');
    } finally {
      setLoading(false);
    }
  };

  const campus = clock ? campusTime(clock) : null;
  const currentDayIndex = campus && isCurrentWeek && todayInTerm ? campus.day - 1 : -1;
  const currentHourFloat = campus ? campus.minute / 60 : -1;
  const showCurrentTime = currentDayIndex >= 0 && currentHourFloat >= firstHour && currentHourFloat < lastHour;
  const currentTimeTop = (currentHourFloat - firstHour) * 80;
  const agendaDays = timetableDays.map((day, i) => ({
    day,
    events: events.filter((event: { dayOfWeek: number }) => event.dayOfWeek === i + 1)
      .sort((a: { startTime: string }, b: { startTime: string }) => parseTime(a.startTime) - parseTime(b.startTime)),
    isToday: currentDayIndex === i,
  }));
  const focused = allEvents.find(event => event.id === focusEvent);
  const agendaDay = selectedDay ?? (focused ? focused.dayOfWeek - 1 : currentDayIndex >= 0 ? currentDayIndex : Math.max(0, agendaDays.findIndex(day => day.events.length)));
  const showToday = todayInTerm && (!isCurrentWeek || agendaDay !== currentDayIndex);
  const changeWeek = (direction: number) => {
    if (week === null) return;
    setWeekChoice(week + direction * 7 * timetableDayMs);
    setSelectedDay(0);
  };

  useEffect(() => {
    if (!focusEvent) return;
    const visible = Array.from(document.querySelectorAll<HTMLElement>('[data-timetable-focus]'))
      .find(element => element.dataset.timetableFocus === focusEvent && element.getClientRects().length > 0);
    visible?.focus({ preventScroll: true });
    visible?.scrollIntoView({ block: 'nearest' });
  }, [focusEvent, week]);

  return (
    <div className="relative talora-timetable">
      <header className="timetable-heading">
        <h1>{heading}</h1>
        <div className="timetable-heading-actions">
          {viewLinks}
          <div className="timetable-event-actions">
            {!!events.length && <PrintButton />}
            {canEdit && courseUnits.length > 0 && (
              <button type="button" className="btn-primary timetable-add-event" onClick={() => {
                const unit = selectedCourse ?? courseUnits[0];
                setFormData({ offeringId: unit.offeringId, title: `${unit.code} - ${unit.title}`, location: '', dayOfWeek: agendaDay + 1, startTime: '08:00', endTime: '10:00' });
                setError('');
                setShowModal(true);
              }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                Add event
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="timetable-toolbar">
        <label className="timetable-course-filter">
          <span className="sr-only">Filter timetable by course</span>
          <select value={courseFilter} onChange={event => setCourseFilter(event.target.value)}>
            <option value="">All courses</option>
            {courseUnits.map(course => (
              <option key={course.offeringId} value={course.offeringId}>{course.code} · {course.title}</option>
            ))}
          </select>
          {selectedCourse && <span className="timetable-filter-caption">{selectedCourse.code} · {selectedCourse.title}</span>}
        </label>
        {week !== null && termDates && (
          <div className="timetable-week-controls">
            <button type="button" className="btn-secondary timetable-week-arrow" aria-label="Previous week" onClick={() => changeWeek(-1)}
              disabled={start !== null && week <= timetableWeekStart(start)}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 6-6 6 6 6"/></svg></button>
            <span aria-live="polite">{dateLabel(0)} – {dateLabel(6)}</span>
            <button type="button" className="btn-secondary timetable-week-arrow" aria-label="Next week" onClick={() => changeWeek(1)}
              disabled={end !== null && week >= timetableWeekStart(end)}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 6 6 6-6 6"/></svg></button>
            {showToday && <button type="button" className="btn-secondary timetable-today" data-current-week={isCurrentWeek} onClick={() => {
              setWeekChoice(null);
              setSelectedDay(campus ? campus.day - 1 : null);
            }}>Today</button>}
            <button type="button" className="btn-secondary timetable-weekend" aria-pressed={showWeekend}
              onClick={() => setShowWeekend(value => !value)}>Weekends</button>
          </div>
        )}
      </div>

      <div className="timetable-agenda">
        <div className="timetable-days" role="group" aria-label="Day of week">
          {agendaDays.map(({ day, events: dayEvents, isToday }, index) => (
            <button key={day} type="button" className={dayEvents.length ? 'has-classes' : undefined}
              aria-label={`${day} ${dateLabel(index)}${isToday ? ', today' : ''}${dayEvents.length ? ', classes scheduled' : ''}`}
              aria-pressed={index === agendaDay} onClick={() => setSelectedDay(index)}>
              <span>{day.slice(0, 3)}</span><span>{dateLabel(index).split(' ')[0]}</span>
            </button>
          ))}
        </div>
        {agendaDays.map(({ day, events: dayEvents, isToday }) => (
            <div className={day === agendaDays[agendaDay].day ? undefined : "timetable-print-day"} key={day} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <h3 style={{ fontSize: '1.125rem', fontWeight: 700, color: isToday ? 'var(--schedule-accent)' : 'var(--schedule-ink)', margin: 0, letterSpacing: '-0.02em' }}>
                  {day}
                </h3>
                {isToday && <span className="timetable-today-label">Today</span>}
                <div style={{ flex: 1, height: '1px', background: 'var(--border-rule)' }} />
              </div>
              
              {dayEvents.length === 0 ? (
                <div className="timetable-empty">
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M4 10h16M8 4v4m8-4v4m-7 7h6"/></svg>
                  <strong>{emptyMessage} on {day}</strong>
                  <p>Choose another day to check for classes.</p>
                  {courseFilter && <button type="button" className="btn-secondary" onClick={() => setCourseFilter('')}>Show all courses</button>}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {dayEvents.map((event: ScheduleEvent) => {
                    const colors = getEventColors(event.offeringId);
                    return (
                      <div key={event.id} data-timetable-focus={event.id === focusEvent ? event.id : undefined} tabIndex={event.id === focusEvent ? -1 : undefined} style={{ position: 'relative', overflow: 'hidden', borderRadius: 'var(--radius-md)', padding: '1rem', background: colors.bg, border: `1px solid ${colors.border}` }}>
                        <div style={{ position: 'relative', zIndex: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div>
                            <div style={{ fontSize: '1.125rem', fontWeight: 600, color: colors.text, marginBottom: '0.375rem', lineHeight: 1.2 }}>{event.title}</div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', color: 'var(--schedule-muted)', display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                              {event.startTime} - {event.endTime}
                            </div>
                            <div style={{ fontSize: '0.8125rem', color: 'var(--schedule-muted)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                              {event.location}
                            </div>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(event.id)}
                              aria-label={`Delete ${event.title}`}
                              style={{ background: 'none', border: 'none', padding: '0.375rem', color: 'var(--color-danger)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
      </div>

      {/* --- DESKTOP VIEW (GRID) --- */}
      <div className="timetable-week">
        {!events.some(event => event.dayOfWeek <= days.length) ? (
          <div className="timetable-empty">
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M4 10h16M8 4v4m8-4v4m-7 7h6"/></svg>
            <strong>{emptyMessage} this week</strong>
            <p>{courseFilter ? 'Check the timetable across all your courses.' : 'Use the week controls to check another week.'}</p>
            {courseFilter && <button type="button" className="btn-secondary" onClick={() => setCourseFilter('')}>Show all courses</button>}
            {!showWeekend && events.some(event => event.dayOfWeek >= 6) && <button type="button" className="btn-secondary" onClick={() => setShowWeekend(true)}>Show weekend classes</button>}
          </div>
        ) : <div style={{ display: 'grid', gridTemplateColumns: `60px repeat(${days.length}, minmax(0, 1fr))`, gap: '1px', background: 'var(--schedule-line)', border: '1px solid var(--schedule-line)', borderRadius: '16px', overflow: 'hidden' }}>
          <div style={{ background: 'var(--schedule-base)', padding: '1rem', textAlign: 'center', fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--schedule-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Time</div>
          {days.map((day, i) => (
            <div key={day} style={{ background: i === currentDayIndex ? 'var(--schedule-surface)' : 'var(--schedule-base)', padding: '1rem', textAlign: 'center', fontSize: '1.125rem', fontWeight: 600, color: i === currentDayIndex ? 'var(--schedule-accent)' : 'var(--schedule-ink)' }}>
              {day}<span className="timetable-date" style={{ color: i === currentDayIndex ? 'var(--schedule-accent)' : undefined }}>{dateLabel(i)}</span>
            </div>
          ))}

          <div style={{ display: 'contents' }}>
            <div style={{ background: 'var(--schedule-base)' }}>
              {hours.map(hour => (
                <div key={hour} style={{ height: '80px', borderTop: '1px solid var(--border-rule)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', color: 'var(--schedule-muted)' }}>
                  {hour.toString().padStart(2, '0')}:00
                </div>
              ))}
            </div>

            {days.map((_, dayIndex) => (
              <div key={dayIndex} style={{ background: dayIndex === currentDayIndex ? 'var(--today-tint)' : 'var(--schedule-surface)', position: 'relative' }}>
                {hours.map(hour => (
                  <div key={hour} style={{ height: '80px', borderTop: '1px solid var(--border-rule)' }} />
                ))}

                {/* Current Time Line */}
                {showCurrentTime && dayIndex === currentDayIndex && (
                  <div className="timetable-now-line" aria-hidden="true" style={{ top: `${currentTimeTop}px` }}>
                    <div style={{ position: 'absolute', left: '-5px', top: '-4px', width: '10px', height: '10px', borderRadius: '50%', background: 'var(--time-line)', boxShadow: '0 0 0 2px var(--schedule-surface)' }} />
                  </div>
                )}

                {events.filter((e: ScheduleEvent) => e.dayOfWeek === dayIndex + 1).map((event: ScheduleEvent) => {
                  const colors = getEventColors(event.offeringId);
                  return (
                    <div 
                      key={event.id}
                      data-timetable-focus={event.id === focusEvent ? event.id : undefined}
                      tabIndex={event.id === focusEvent ? -1 : undefined}
                      style={{
                        ...getEventStyle(event),
                        background: colors.bg,
                        border: `1px solid ${colors.border}`,
                        borderRadius: 'var(--radius-md)',
                        padding: '0.5rem 0.625rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem',
                        overflow: 'hidden',
                        zIndex: 10
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: colors.text, lineHeight: 1.2, letterSpacing: '-0.01em' }}>
                          {event.title}
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(event.id)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--schedule-muted)', padding: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            title="Delete event"
                            aria-label={`Delete ${event.title}`}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                          </button>
                        )}
                      </div>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: 'var(--schedule-muted)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                        {event.startTime}–{event.endTime} · {event.location}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>}
      </div>

      {/* Add Event Modal */}
      <Modal
        open={showModal}
        onOpenChange={open => {
          if (!open && !loading) setShowModal(false);
        }}
        title="Add event"
        description="Schedule a new lecture or lab session"
        className="max-w-md"
      >
        {error && (
          <div role="alert" style={{ padding: '0.75rem', marginBottom: '1rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.875rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-danger)' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleAdd} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div>
            <label htmlFor="timetable-course-unit" className="label">Course unit</label>
            <select
              id="timetable-course-unit"
              className="input-line"
              value={formData.offeringId}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setFormData({ ...formData, offeringId: e.target.value, title: e.target.options[e.target.selectedIndex].text })
              }
              required
            >
              <option value="">Select a course…</option>
              {courseUnits.map((cu: { id: string; offeringId: string; code: string; title: string }) => (
                <option key={cu.id} value={cu.offeringId}>{cu.code} - {cu.title}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '140px' }}>
              <label htmlFor="timetable-day" className="label">Day of week</label>
              <select
                id="timetable-day"
                className="input-line"
                value={formData.dayOfWeek}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  setFormData({ ...formData, dayOfWeek: Number(e.target.value) })
                }
                required
              >
                {timetableDays.map((d: string, i: number) => <option key={i + 1} value={i + 1}>{d}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: '140px' }}>
              <label htmlFor="timetable-location" className="label">Location</label>
              <input
                id="timetable-location"
                type="text"
                className="input-line"
                value={formData.location}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, location: e.target.value })}
                placeholder="e.g. Room 101"
                required
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '140px' }}>
              <label htmlFor="timetable-start-time" className="label">Start time</label>
              <input
                id="timetable-start-time"
                type="time"
                className="input-line"
                value={formData.startTime}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, startTime: e.target.value })}
                required
              />
            </div>
            <div style={{ flex: 1, minWidth: '140px' }}>
              <label htmlFor="timetable-end-time" className="label">End time</label>
              <input
                id="timetable-end-time"
                type="time"
                className="input-line"
                value={formData.endTime}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, endTime: e.target.value })}
                required
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
            <button type="button" onClick={() => setShowModal(false)} className="btn-secondary" disabled={loading}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? 'Adding…' : 'Add event'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={pendingDeleteId !== null}
        onClose={() => setPendingDeleteId(null)}
        onConfirm={() => {
          if (pendingDeleteId) void handleDelete(pendingDeleteId);
        }}
        title="Delete event?"
        description="This scheduled session will be removed from the class timetable."
        confirmText="Delete event"
        destructive
      />
    </div>
  );
}
