/**
 * Quiet / gathering windows for doorbell soft-cue mode.
 * Edit WINDOWS + timeZone for your site (defaults are examples only).
 */

export type ServiceWindowStatus = {
  active: boolean;
  timezone: "America/New_York";
  /** Human label when inside a window, else null. */
  label: string | null;
  windows: Array<{ day: string; start: string; end: string }>;
};

const WINDOWS = [
  { day: "Sunday", start: "8:00am", end: "1:00pm" },
  { day: "Wednesday", start: "6:30pm", end: "9:30pm" },
] as const;

/** Central wall-clock parts for "now" (handles DST via IANA tz). */
function centralParts(now = new Date()): {
  dayOfWeek: number;
  totalMins: number;
} {
  const centralString = now.toLocaleString("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const [datePart, timePart] = centralString.split(", ");
  const [month, day, year] = datePart.split("/");
  const [hour, min] = timePart.split(":");
  const central = new Date(`${year}-${month}-${day}T${hour}:${min}:00`);
  return {
    dayOfWeek: central.getDay(),
    totalMins: central.getHours() * 60 + central.getMinutes(),
  };
}

export function isServiceWindow(now = new Date()): boolean {
  // Opt-out for rare ops (e.g. testing speakers during a gathering).
  if (/^(1|true|yes|on)$/i.test((process.env.DOORBELL_ALLOW_DURING_SERVICE || "").trim())) {
    return false;
  }
  const { dayOfWeek, totalMins } = centralParts(now);
  // Sunday 8:00 – 13:00
  if (dayOfWeek === 0 && totalMins >= 8 * 60 && totalMins < 13 * 60) return true;
  // Wednesday 18:30 – 21:30
  if (dayOfWeek === 3 && totalMins >= 18 * 60 + 30 && totalMins < 21 * 60 + 30) {
    return true;
  }
  return false;
}

export function getServiceWindowStatus(now = new Date()): ServiceWindowStatus {
  const active = isServiceWindow(now);
  let label: string | null = null;
  if (active) {
    const { dayOfWeek } = centralParts(now);
    label = dayOfWeek === 0 ? "Sunday gathering" : "Wednesday Bible study";
  }
  return {
    active,
    timezone: "America/New_York",
    label,
    windows: [...WINDOWS],
  };
}
