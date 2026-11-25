// Shared event rules: what "today" is, whether registration is open, and how many spots are taken.
// "Today" is computed in the chapter's timezone (default India, UTC+5:30; override with TZ_OFFSET_MIN).
const OFFSET_MIN = Number.isFinite(+process.env.TZ_OFFSET_MIN) && process.env.TZ_OFFSET_MIN !== '' ? +process.env.TZ_OFFSET_MIN : 330;
const today = (now = Date.now()) => new Date(now + OFFSET_MIN * 60000).toISOString().slice(0, 10);

const COUNTS = ['registered', 'attended']; // statuses that take a spot

// taken: number of spots used for this event
function regState(ev, taken, now = Date.now()) {
  const t = today(now), d = ev.event_date ? String(ev.event_date).slice(0, 10) : null;
  if (d && d < t) return 'past';
  if (!ev.registration_open) return 'none';
  if (ev.reg_deadline && String(ev.reg_deadline).slice(0, 10) < t) return 'closed';
  if (ev.capacity && taken >= ev.capacity) return 'full';
  return 'open';
}

function takenByEvent(regs) {
  const m = new Map();
  for (const r of regs) if (COUNTS.includes(r.status)) m.set(r.event_id, (m.get(r.event_id) || 0) + 1);
  return m;
}

// public shape of an event: no personal data, only counts
function publicEvent(e, taken = 0, now = Date.now()) {
  const state = regState(e, taken, now);
  return {
    id: e.id, title: e.title, type: e.type, date: e.event_date || null, time: e.start_time || '', venue: e.venue || '',
    description: e.description || '', capacity: e.capacity || null, taken, spots_left: e.capacity ? Math.max(0, e.capacity - taken) : null,
<<<<<<< HEAD
    deadline: e.reg_deadline || null, team_max: e.team_max || 1, state,
=======
    deadline: e.reg_deadline || null, team_max: e.team_max || 1, state, recap: state === 'past' ? (e.recap || '') : '',
>>>>>>> 5616128 (ai_chat_bot)
  };
}

module.exports = { today, regState, takenByEvent, publicEvent, COUNTS };
