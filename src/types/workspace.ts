export type AdvisorSeatId =
  | 'philosophy'
  | 'systems'
  | 'sociology'
  | 'governance'
  | 'guest';

export type EpistemicStatus =
  | 'verified'
  | 'hypothesis'
  | 'deferred'
  | 'rejected';

export type QuestionStatus = 'ready' | 'asked' | 'answered';

export type ActivityStatus = 'unstarted' | 'in_review' | 'locked' | 'deferred';

export type CharterCategory = 'idea' | 'integrity' | 'philosophy' | 'determinism' | 'archive';

export type CharterRatification = 'ratified' | 'draft' | 'archived_readonly';

export type BridgeDecisionStatus = 'awaiting_council' | 'candidate_shortlist' | 'locked';

export interface AdvisorSeat {
  id: AdvisorSeatId;
  titleAr: string;
  titleEn: string;
  mandateAr: string;
  focusQuestionsCount?: number;
}

export interface CouncilQuestionPacket {
  id: string;
  seatId: AdvisorSeatId;
  questionAr: string;
  purposeAr: string;
  status: QuestionStatus;
  createdAt: string;
}

export interface CouncilEntry {
  id: string;
  seatId: AdvisorSeatId;
  guestRoleLabel?: string;
  sessionDate: string;
  promptAsked: string;
  verbatimResponse: string;
  engineeringCritique: string;
  epistemicStatus: EpistemicStatus;
  decisionSummary: string;
  createdAt: string;
}

export interface CharterSection {
  id: string;
  code: string;
  titleAr: string;
  category: CharterCategory;
  ratification: CharterRatification;
  epistemicStatus: EpistemicStatus;
  bodyAr: string;
  updatedAt: string;
  readonly?: boolean;
}

export type RealizationStatus = 'none' | 'partial' | 'complete';

export type ExecutionStatusOption = 'completed' | 'partial' | 'unavailable';

export type WorkflowRunStatus = 'not_run' | 'pending' | 'failed' | 'success';

export type GoalD3Status = 'deferred_stage4' | 'in_progress' | 'achieved' | 'killed';

export interface ProjectGoal {
  id: string;
  code: string;
  titleAr: string;
  charterRefId: string;
  successCriteriaAr: string;
  d3Status: GoalD3Status;
}

export interface ActivityKpiItem {
  id: string;
  nameAr: string;
  measurementScopeAr: string;
}

export interface WorkActivity {
  id: string;
  code: string;
  stageOrder: 1 | 2 | 3 | 4;
  titleAr: string;
  charterRefId: string;
  goalId?: string;
  inputsAr: string;
  outputsAr: string;
  acceptanceGateAr: string;
  kpisAr?: string;
  kpiItems?: ActivityKpiItem[];
  executionMethodAr?: string;
  executionStatus?: ExecutionStatusOption;
  workflowStatus?: WorkflowRunStatus;
  workflowPath?: string;
  completionPercent?: number | null;
  executorAr?: string;
  executedAt?: string;
  executionRunner?: 'github_actions' | 'governance_review' | 'pending_github_actions';
  realizationStatus?: RealizationStatus;
  epistemicStatus?: EpistemicStatus;
  verificationEvidenceAr?: string;
  status: ActivityStatus;
  updatedAt: string;
}

export interface EngineCandidate {
  id: string;
  name: string;
  provider: string;
  domainAr: string;
  publicationCadence: string;
  revisionBehaviorAr: string;
  asOfConstraintAr: string;
  deliberationNoteAr: string;
}

export interface ProjectMeta {
  name: string;
  repoUrl: string;
  activeStage: 1 | 2 | 3 | 4;
  bridgeStatus: BridgeDecisionStatus;
  bridgeRationaleAr: string;
  lastSavedAt: string;
}

export interface WorkspaceState {
  project: ProjectMeta;
  seats: AdvisorSeat[];
  questions: CouncilQuestionPacket[];
  councilEntries: CouncilEntry[];
  charterSections: CharterSection[];
  goals?: ProjectGoal[];
  activities: WorkActivity[];
  engineCandidates: EngineCandidate[];
}

export type ActiveTab =
  | 'forecasts'
  | 'observatory'
  | 'council'
  | 'charter'
  | 'design'
  | 'activities'
  | 'engines';
