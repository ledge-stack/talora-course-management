'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/Modals';

export default function TimetableGrid({ events, canEdit = false, courseUnits = [] }: any) {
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

  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const hours = Array.from({ length: 10 }, (_, i) => i + 8);

  // Parse time "HH:MM"
  const parseTime = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    return h + (m / 60);
  };

  const courseColors = [
    { bg: 'var(--color-primary-transparent)', border: 'var(--color-primary)' },
    { bg: 'var(--color-success-bg)', border: 'var(--color-success)' },
    { bg: 'var(--color-warning-bg)', border: 'var(--color-warning)' },
    { bg: 'var(--color-danger-bg)', border: 'var(--color-danger)' },
    { bg: 'rgba(232, 121, 249, 0.1)', border: 'var(--color-accent-violet)' },
    { bg: 'rgba(45, 212, 191, 0.1)', border: 'var(--color-accent-teal)' }
  ];

  const getEventColors = (offeringId: string) => {
    let hash = 0;
    for (let i = 0; i < offeringId.length; i++) {
      hash = offeringId.charCodeAt(i) + ((hash << 5) - hash);
    }
    return courseColors[Math.abs(hash) % courseColors.length];
  };

  const getEventStyle = (event: any) => {
    const startHour = parseTime(event.startTime);
    const endHour = parseTime(event.endTime);
    const duration = endHour - startHour;
    const topOffset = (startHour - 8) * 80;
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
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Get current time line position
  const now = new Date();
  const currentDayIndex = now.getDay() - 1; // 0 = Monday
  const currentHourFloat = now.getHours() + now.getMinutes() / 60;
  const showCurrentTime = currentDayIndex >= 0 && currentDayIndex < 5 && currentHourFloat >= 8 && currentHourFloat <= 18;
  const currentTimeTop = (currentHourFloat - 8) * 80;

  const agendaDays = days.map((day, i) => {
    const dayEvents = events.filter((e: any) => e.dayOfWeek === i + 1).sort((a: any, b: any) => parseTime(a.startTime) - parseTime(b.startTime));
    return { day, events: dayEvents, isToday: currentDayIndex === i };
  }).filter(d => d.events.length > 0 || d.isToday);

  return (
    <div className="relative">
      {canEdit && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1.25rem' }}>
          <button className="btn-primary" onClick={() => setShowModal(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Event
          </button>
        </div>
      )}

      {/* --- MOBILE VIEW (LIST) --- */}
      <div className="mobile-timetable-list" style={{ flexDirection: 'column', gap: '1.5rem' }}>
        {agendaDays.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)', fontStyle: 'italic', fontFamily: 'var(--font-display)', fontSize: '1.125rem', border: '1px solid var(--border-rule)', borderRadius: 'var(--radius-md)' }}>
            No events scheduled.
          </div>
        ) : (
          agendaDays.map(({ day, events: dayEvents, isToday }) => (
            <div key={day} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <h3 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.375rem', fontWeight: 700, color: isToday ? 'var(--color-primary)' : 'var(--color-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>
                  {day}
                </h3>
                {isToday && <span className="stamp stamp-danger" style={{ padding: '0.125rem 0.375rem' }}>Today</span>}
                <div style={{ flex: 1, height: '1px', background: 'var(--border-rule)' }} />
              </div>
              
              {dayEvents.length === 0 ? (
                <div style={{ fontSize: '0.875rem', color: 'var(--color-text-muted)', fontStyle: 'italic', paddingLeft: '0.5rem' }}>No events</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {dayEvents.map((event: any) => {
                    const colors = getEventColors(event.offeringId);
                    return (
                      <div key={event.id} style={{ position: 'relative', overflow: 'hidden', borderRadius: 'var(--radius-md)', padding: '1rem', background: 'var(--color-bg-surface)', border: `1px solid ${colors.border}` }}>
                        <div style={{ position: 'absolute', inset: 0, opacity: 0.05, background: colors.border }} />
                        <div style={{ position: 'relative', zIndex: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div>
                            <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.125rem', fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.375rem', lineHeight: 1.2 }}>{event.title}</div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                              {event.startTime} - {event.endTime}
                            </div>
                            <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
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
          ))
        )}
      </div>

      {/* --- DESKTOP VIEW (GRID) --- */}
      <div className="desktop-timetable-grid table-responsive-wrapper">
        <div style={{ display: 'grid', gridTemplateColumns: '60px repeat(5, 1fr)', gap: '1px', background: 'var(--border-rule)', border: '1px solid var(--border-rule)', overflow: 'hidden', minWidth: '700px' }}>
          <div style={{ background: 'var(--color-bg-base)', padding: '1rem', textAlign: 'center', fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Time</div>
          {days.map((day, i) => (
            <div key={day} style={{ background: 'var(--color-bg-base)', padding: '1rem', textAlign: 'center', fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.125rem', fontWeight: 600, color: i === currentDayIndex ? 'var(--color-primary)' : 'var(--color-text-primary)' }}>
              {day}
            </div>
          ))}

          <div style={{ display: 'contents' }}>
            <div style={{ background: 'var(--color-bg-base)' }}>
              {hours.map(hour => (
                <div key={hour} style={{ height: '80px', borderTop: '1px solid var(--border-rule)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', color: 'var(--color-text-muted)' }}>
                  {hour.toString().padStart(2, '0')}:00
                </div>
              ))}
            </div>

            {days.map((_, dayIndex) => (
              <div key={dayIndex} style={{ background: 'var(--color-bg-surface)', position: 'relative' }}>
                {hours.map(hour => (
                  <div key={hour} style={{ height: '80px', borderTop: '1px solid var(--border-rule)' }} />
                ))}

                {/* Current Time Line */}
                {showCurrentTime && dayIndex === currentDayIndex && (
                  <div style={{ position: 'absolute', top: `${currentTimeTop}px`, left: 0, right: 0, height: '1px', background: 'var(--color-danger)', zIndex: 20 }}>
                    <div style={{ position: 'absolute', left: '-4px', top: '-4px', width: '9px', height: '9px', borderRadius: '50%', background: 'var(--color-danger)', boxShadow: '0 0 0 2px var(--color-bg-surface)' }} />
                  </div>
                )}

                {events.filter((e: any) => e.dayOfWeek === dayIndex + 1).map((event: any) => {
                  const colors = getEventColors(event.offeringId);
                  return (
                    <div 
                      key={event.id} 
                      style={{
                        ...getEventStyle(event),
                        background: colors.bg,
                        border: `1px solid ${colors.border}`,
                        padding: '0.5rem 0.625rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem',
                        overflow: 'hidden',
                        zIndex: 10
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-primary)', lineHeight: 1.1, letterSpacing: '-0.01em' }}>
                          {event.title}
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(event.id)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            title="Delete event"
                            aria-label={`Delete ${event.title}`}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                          </button>
                        )}
                      </div>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                        {event.location}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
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
                {days.map((d: string, i: number) => <option key={i + 1} value={i + 1}>{d}</option>)}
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
