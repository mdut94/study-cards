// Spaced repetition scheduler (SM-2 style, similar to how Anki works).
//
// Every card has a "state":
//   new        – never studied
//   learning   – being learned for the first time (short steps: 1 min, 10 min)
//   review     – learned; comes back after a number of days
//   relearning – was forgotten during review; short 10 min step, then back to review
//
// Ratings: 1 = Again, 2 = Hard, 3 = Good, 4 = Easy

export const Rating = { Again: 1, Hard: 2, Good: 3, Easy: 4 };

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

export const settings = {
  learningSteps: [1, 10],   // minutes
  relearningSteps: [10],    // minutes
  graduatingInterval: 1,    // days (after "Good" on the last learning step)
  easyInterval: 4,          // days (after "Easy" on a new card)
  startingEase: 2.5,
  minEase: 1.3,
  newPerDay: 20,
  dayStartsAtHour: 4,       // like Anki: a new "day" starts at 4am
};

export function newCard(deckId, front, back) {
  return {
    id: crypto.randomUUID(),
    deckId,
    front,
    back,
    created: Date.now(),
    state: 'new',
    step: 0,
    due: Date.now(),
    interval: 0,
    ease: settings.startingEase,
    reps: 0,
    lapses: 0,
    firstStudied: null,
  };
}

// The start of the study "day" that `now` falls in (4am local time).
export function dayStart(now) {
  const d = new Date(now);
  d.setHours(settings.dayStartsAtHour, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.getTime();
}

function dueInDays(now, days) {
  const d = new Date(dayStart(now));
  d.setDate(d.getDate() + days);
  return d.getTime();
}

// Returns a NEW card object with its schedule updated. Does not change the input.
export function schedule(card, rating, now = Date.now()) {
  const c = { ...card, reps: card.reps + 1 };
  if (!c.firstStudied) c.firstStudied = now;

  const graduate = (days) => {
    c.state = 'review';
    c.step = 0;
    c.interval = days;
    c.due = dueInDays(now, days);
  };

  if (card.state === 'new' || card.state === 'learning') {
    const steps = settings.learningSteps;
    const step = card.state === 'new' ? 0 : card.step;
    c.state = 'learning';
    if (rating === Rating.Again) {
      c.step = 0;
      c.due = now + steps[0] * MIN;
    } else if (rating === Rating.Hard) {
      c.step = step;
      const wait = step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[step];
      c.due = now + wait * MIN;
    } else if (rating === Rating.Good) {
      if (step + 1 >= steps.length) graduate(settings.graduatingInterval);
      else {
        c.step = step + 1;
        c.due = now + steps[step + 1] * MIN;
      }
    } else {
      graduate(settings.easyInterval);
    }
    return c;
  }

  if (card.state === 'relearning') {
    const steps = settings.relearningSteps;
    if (rating === Rating.Again || rating === Rating.Hard) {
      c.step = 0;
      c.due = now + steps[0] * MIN;
    } else if (rating === Rating.Good && card.step + 1 < steps.length) {
      c.step = card.step + 1;
      c.due = now + steps[c.step] * MIN;
    } else {
      graduate(rating === Rating.Easy ? card.interval + 1 : card.interval);
    }
    return c;
  }

  // review
  const ivl = Math.max(1, card.interval);
  if (rating === Rating.Again) {
    c.lapses = card.lapses + 1;
    c.ease = Math.max(settings.minEase, card.ease - 0.2);
    c.interval = Math.max(1, Math.round(ivl * 0.2));
    c.state = 'relearning';
    c.step = 0;
    c.due = now + settings.relearningSteps[0] * MIN;
    return c;
  }
  // Each button always gives a longer wait than the one before it.
  const hardDays = Math.max(ivl + 1, Math.round(ivl * 1.2));
  const goodDays = Math.max(hardDays + 1, Math.round(ivl * card.ease));
  const easyDays = Math.max(goodDays + 1, Math.round(ivl * card.ease * 1.3));
  let days;
  if (rating === Rating.Hard) {
    c.ease = Math.max(settings.minEase, card.ease - 0.15);
    days = hardDays;
  } else if (rating === Rating.Good) {
    days = goodDays;
  } else {
    c.ease = card.ease + 0.15;
    days = easyDays;
  }
  graduate(days);
  return c;
}

// Short label for a button, e.g. "1m", "10m", "3d", "2mo".
export function formatWait(ms) {
  const m = Math.max(1, Math.round(ms / MIN));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(ms / DAY);
  if (d < 31) return `${d}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

export function previews(card, now = Date.now()) {
  const out = {};
  for (const r of [1, 2, 3, 4]) {
    const next = schedule(card, r, now);
    out[r] = next.state === 'review' ? formatWait(next.interval * DAY) : formatWait(next.due - now);
  }
  return out;
}

export function isDue(card, now = Date.now()) {
  return card.state !== 'new' && card.due <= now;
}

// How many new cards can still be introduced today for this list of cards.
export function newLeftToday(cards, now = Date.now()) {
  const start = dayStart(now);
  const studiedToday = cards.filter((c) => c.firstStudied && c.firstStudied >= start).length;
  return Math.max(0, settings.newPerDay - studiedToday);
}

export function counts(cards, now = Date.now()) {
  const due = cards.filter((c) => isDue(c, now)).length;
  const newCount = cards.filter((c) => c.state === 'new').length;
  return {
    total: cards.length,
    due,
    new: Math.min(newCount, newLeftToday(cards, now)),
    newTotal: newCount,
  };
}

// The cards to study right now: due cards first, then today's share of new cards.
export function buildQueue(cards, now = Date.now()) {
  const due = cards.filter((c) => isDue(c, now)).sort((a, b) => a.due - b.due);
  const fresh = cards
    .filter((c) => c.state === 'new')
    .sort((a, b) => a.created - b.created)
    .slice(0, newLeftToday(cards, now));
  return [...due, ...fresh];
}
