import type { WorkspaceState, WorkflowStage } from "./types.ts";

export const WORKFLOW_STAGES: {
  id: WorkflowStage;
  stepNumber: number;
  label: string;
  description: string;
}[] = [
  {
    id: "data",
    stepNumber: 1,
    label: "1. Data & Metrics",
    description: "Select KPIs, filter streams, and draft dashboard metadata.",
  },
  {
    id: "layout",
    stepNumber: 2,
    label: "2. Layout & Widgets",
    description: "Customize widget charts, notes, and selected components.",
  },
  {
    id: "rules",
    stepNumber: 3,
    label: "3. Rules & Thresholds",
    description: "Run temporary what-if calculations and alert thresholds.",
  },
  {
    id: "publish",
    stepNumber: 4,
    label: "4. Review & Publish",
    description: "Verify permissions and resume/complete multi-step publishing.",
  },
];

export function createInitialWorkspaceState(
  workspaceId = "q4-revenue-ops"
): WorkspaceState {
  return {
    workspaceId,
    title: "Q4 Revenue & Growth Ops Dashboard",
    workflowStage: "layout",
    role: "editor",
    selectedWidgetId: "w-mrr",
    selectedFilterTags: ["Revenue", "SaaS"],
    widgets: [
      {
        id: "w-mrr",
        title: "Monthly Recurring Revenue",
        metric: "MRR ($k)",
        value: 148,
        chartType: "line",
        threshold: 120,
        notes: "Tracking steady enterprise expansion in Q4.",
      },
      {
        id: "w-churn",
        title: "Net Logo Churn",
        metric: "Churn (%)",
        value: 2.4,
        chartType: "bar",
        threshold: 3.5,
        notes: "Watch SMB cohort renewals next week.",
      },
      {
        id: "w-activation",
        title: "Trial-to-Paid Conversion",
        metric: "Conv (%)",
        value: 18.6,
        chartType: "kpi",
        threshold: 15,
        notes: "Onboarding checklist v2 lifted conversion.",
      },
      {
        id: "w-latency",
        title: "API P95 Latency",
        metric: "Latency (ms)",
        value: 142,
        chartType: "line",
        threshold: 200,
        notes: "Edge caching enabled on EU region.",
      },
    ],
    unsavedDrafts: {
      executiveSummary: "",
      alertPolicyNote: "",
    },
    tempCalc: {
      growthRatePct: 14,
      monthlyBurn: 42000,
      targetRunwayMonths: 18,
    },
    partialAction: {
      actionName: "Publish Dashboard Snapshot",
      active: false,
      currentStep: 0,
      totalSteps: 3,
      completedSubsteps: [],
      targetWidgetIds: ["w-mrr", "w-churn"],
    },
    ui: {
      scrollY: 0,
      activeTab: "canvas",
      openPanel: "inspector",
      focusedField: null,
      searchQuery: "",
    },
  };
}
