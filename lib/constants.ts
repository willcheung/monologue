export const CATEGORIES = [
  "communication", "social", "calendar", "purchase", "reservation", "finance", "code",
  "file", "task", "account", "crm", "database", "deployment", "form", "other",
] as const;

export const STATUSES = ["completed", "failed", "pending"] as const;
export const SOURCES = ["self_reported", "verified", "observed"] as const;
export const ATTENTION_NEEDS_YOU = "needs_you" as const;
export const TRIAGE_STATES = ["resolved", "dismissed"] as const;

export type ActionCategory = (typeof CATEGORIES)[number];
export type ActionStatus = (typeof STATUSES)[number];
export type ActionAttention = typeof ATTENTION_NEEDS_YOU;
export type ActionTriageState = (typeof TRIAGE_STATES)[number];

export function isOpenTriage(triageState: string | null | undefined) {
  return triageState == null;
}

export function isOpenItem(action: { status: string; triageState?: string | null }) {
  return (action.status === "failed" || action.status === "pending") && isOpenTriage(action.triageState);
}

export const CATEGORY_PRESENTATION: Record<ActionCategory, { emoji: string; label: string }> = {
  communication: { emoji: "💬", label: "Communication" },
  social: { emoji: "📣", label: "Social media" },
  calendar: { emoji: "📅", label: "Calendar" },
  purchase: { emoji: "🛍️", label: "Purchase" },
  reservation: { emoji: "🎫", label: "Reservation" },
  finance: { emoji: "💰", label: "Finance" },
  code: { emoji: "💻", label: "Code" },
  file: { emoji: "📄", label: "File" },
  task: { emoji: "✅", label: "Task" },
  account: { emoji: "⚙️", label: "Account" },
  crm: { emoji: "🤝", label: "CRM" },
  database: { emoji: "🗄️", label: "Database" },
  deployment: { emoji: "🚀", label: "Deployment" },
  form: { emoji: "📝", label: "Form" },
  other: { emoji: "✨", label: "Other" },
};

export function categoryPresentation(category: string) {
  return CATEGORY_PRESENTATION[category as ActionCategory] ?? CATEGORY_PRESENTATION.other;
}
