import 'dotenv/config';
import {execFileSync, spawn} from 'child_process';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath, pathToFileURL} from 'url';
import {INITIAL_WORKSPACE} from './src/data/initialWorkspace.ts';
import {
  buildZipArchive,
  collectAnalystDossierFiles,
  getUnifiedLiveState,
  refreshLiveExternalSources,
} from './src/server/unifiedDossier.ts';
import type {WorkspaceState} from './src/types/workspace.ts';
import {buildRepoExportFiles} from './src/utils/repoExporter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const WORKSPACE_FILE = path.join(DATA_DIR, 'cdc_chaos_workspace.json');

function migrateWorkspaceState(parsed: WorkspaceState): {state: WorkspaceState; changed: boolean} {
  let changed = false;
  const goals =
    Array.isArray(parsed.goals) && parsed.goals.length > 0
      ? parsed.goals
      : INITIAL_WORKSPACE.goals;
  if (!Array.isArray(parsed.goals) || parsed.goals.length === 0) {
    changed = true;
  }

  const defaultGoalByCode = new Map(
    INITIAL_WORKSPACE.activities.map((a) => [a.code, a.goalId]),
  );

  let activities = parsed.activities.map((act) => {
    if (!act.goalId) {
      changed = true;
      const fallbackGoal =
        defaultGoalByCode.get(act.code) ??
        (act.stageOrder <= 2 ? 'goal-01' : act.stageOrder === 3 ? 'goal-02' : 'goal-04');
      return {...act, goalId: fallbackGoal};
    }
    return act;
  });

  if (!activities.some((a) => a.code === 'ACT-03F')) {
    const act03f = INITIAL_WORKSPACE.activities.find((a) => a.code === 'ACT-03F');
    if (act03f) {
      const idx04 = activities.findIndex((a) => a.code === 'ACT-04');
      if (idx04 >= 0) {
        activities = [
          ...activities.slice(0, idx04),
          act03f,
          ...activities.slice(idx04),
        ];
      } else {
        activities = [...activities, act03f];
      }
      changed = true;
    }
  }

  const defaultAct04 = INITIAL_WORKSPACE.activities.find((a) => a.code === 'ACT-04');
  if (defaultAct04) {
    activities = activities.map((act) => {
      if (
        act.code === 'ACT-04' &&
        act.status === 'unstarted' &&
        (act.kpisAr ?? '').includes('5/5')
      ) {
        changed = true;
        return defaultAct04;
      }
      return act;
    });
  }

  for (const stage4Code of ['ACT-04A', 'ACT-04B', 'ACT-04C', 'ACT-04D']) {
    if (!activities.some((a) => a.code === stage4Code)) {
      const def = INITIAL_WORKSPACE.activities.find((a) => a.code === stage4Code);
      if (def) {
        activities = [...activities, def];
        changed = true;
      }
    }
  }

  return {
    state: {
      ...parsed,
      goals,
      activities,
    },
    changed,
  };
}

function ensureWorkspaceFile(): WorkspaceState {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(WORKSPACE_FILE)) {
    fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(INITIAL_WORKSPACE, null, 2), 'utf8');
    return INITIAL_WORKSPACE;
  }
  try {
    const raw = fs.readFileSync(WORKSPACE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as WorkspaceState;
    if (
      !parsed ||
      !parsed.project ||
      (parsed.project.name !== 'CDC-CHAOS' && parsed.project.name !== 'CDC-CHAOS-Gemini')
    ) {
      fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(INITIAL_WORKSPACE, null, 2), 'utf8');
      return INITIAL_WORKSPACE;
    }
    const {state, changed} = migrateWorkspaceState(parsed);
    if (changed) {
      fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(state, null, 2), 'utf8');
    }
    return state;
  } catch {
    fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(INITIAL_WORKSPACE, null, 2), 'utf8');
    return INITIAL_WORKSPACE;
  }
}

function validateWorkspacePayload(body: unknown): body is WorkspaceState {
  if (!body || typeof body !== 'object') return false;
  const candidate = body as Partial<WorkspaceState>;
  if (
    !candidate.project ||
    (candidate.project.name !== 'CDC-CHAOS' && candidate.project.name !== 'CDC-CHAOS-Gemini')
  ) {
    return false;
  }
  if (
    !Array.isArray(candidate.seats) ||
    !Array.isArray(candidate.questions) ||
    !Array.isArray(candidate.councilEntries) ||
    !Array.isArray(candidate.charterSections) ||
    !Array.isArray(candidate.activities) ||
    !Array.isArray(candidate.engineCandidates)
  ) {
    return false;
  }
  return true;
}

async function createServer() {
  const app = express();
  app.use(express.json({limit: '2mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true, project: 'CDC-CHAOS-Gemini'});
  });

  app.get('/api/workspace', (_req, res) => {
    const state = ensureWorkspaceFile();
    res.json(state);
  });

  app.put('/api/workspace', (req, res) => {
    if (!validateWorkspacePayload(req.body)) {
      res.status(400).json({error: 'Invalid workspace payload structure.'});
      return;
    }
    const updated: WorkspaceState = {
      ...req.body,
      project: {
        ...req.body.project,
        lastSavedAt: new Date().toISOString(),
      },
    };
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(updated, null, 2), 'utf8');
    res.json(updated);
  });

  app.post('/api/workspace/reset', (_req, res) => {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    const fresh: WorkspaceState = {
      ...INITIAL_WORKSPACE,
      project: {
        ...INITIAL_WORKSPACE.project,
        lastSavedAt: new Date().toISOString(),
      },
    };
    fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(fresh, null, 2), 'utf8');
    res.json(fresh);
  });

  function collectRepoDiskFiles(): Array<{path: string; content: string | Buffer}> {
    const repoDir = path.resolve(__dirname, 'cdc-chaos-repo');
    const out: Array<{path: string; content: string | Buffer}> = [];
    if (!fs.existsSync(repoDir)) return out;
    const walk = (dir: string, relBase: string) => {
      const entries = fs.readdirSync(dir, {withFileTypes: true});
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (ent.name === '.git' || ent.name === '__pycache__') continue;
        const abs = path.join(dir, ent.name);
        const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
        if (ent.isDirectory()) {
          walk(abs, rel);
        } else if (ent.isFile()) {
          out.push({path: rel, content: fs.readFileSync(abs)});
        }
      }
    };
    walk(repoDir, '');
    return out;
  }

  function collectFullGeminiRepoDiskFiles(): Array<{path: string; content: Buffer}> {
    const ignoreNames = new Set([
      '.git',
      'node_modules',
      'dist',
      '__pycache__',
      '.DS_Store',
      '.env',
      '.env.local',
      '.env.production',
    ]);
    const out: Array<{path: string; content: Buffer}> = [];
    const walk = (dir: string, relBase: string) => {
      const entries = fs.readdirSync(dir, {withFileTypes: true});
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (ignoreNames.has(ent.name)) continue;
        const abs = path.join(dir, ent.name);
        const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
        if (rel === 'data/cdc_chaos_workspace.json') continue;
        if (ent.isDirectory()) {
          walk(abs, rel);
        } else if (ent.isFile()) {
          out.push({path: rel, content: fs.readFileSync(abs)});
        }
      }
    };
    walk(__dirname, '');
    return out;
  }

  app.get('/api/export', (_req, res) => {
    const state = ensureWorkspaceFile();
    const files = buildRepoExportFiles(state);
    res.json({project: state.project.name, repoUrl: state.project.repoUrl, files});
  });

  app.get('/api/export/bundle.zip', (_req, res) => {
    const state = ensureWorkspaceFile();
    const diskFiles = collectRepoDiskFiles();
    const seen = new Set(diskFiles.map((f) => f.path));
    const fallbackFiles = buildRepoExportFiles(state).filter((f) => !seen.has(f.path));
    const files: Array<{path: string; content: string | Buffer}> = [
      ...diskFiles,
      ...fallbackFiles,
    ];
    const zipBuffer = buildZipArchive(files);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="cdc-chaos-bundle.zip"',
    );
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  });

  interface LiveRefreshJobState {
    status: 'idle' | 'running' | 'succeeded' | 'partial_success' | 'failed';
    jobId: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    error: string | null;
    refreshMeta: Record<string, unknown> | null;
    pythonIngestionExitCode: number | null;
    stalePlatforms: string[];
    failedPlatforms: string[];
    stage3GatePassed: boolean | null;
  }

  const liveRefreshJob: LiveRefreshJobState = {
    status: 'idle',
    jobId: null,
    startedAt: null,
    finishedAt: null,
    error: null,
    refreshMeta: null,
    pythonIngestionExitCode: null,
    stalePlatforms: [],
    failedPlatforms: [],
    stage3GatePassed: null,
  };

  function runPythonStep(
    args: string[],
    timeoutMs: number,
  ): Promise<{exitCode: number; error: string | null}> {
    return new Promise((resolve) => {
      const repoDir = path.join(__dirname, 'cdc-chaos-repo');
      const child = spawn('python3', args, {
        cwd: repoDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderrTail = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-1000);
      });
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        resolve({
          exitCode: 124,
          error: `${args[0]} timed out after ${Math.round(timeoutMs / 1000)}s`,
        });
      }, timeoutMs);

      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({exitCode: 1, error: err.message});
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({
          exitCode: code ?? 1,
          error: code === 0 ? null : stderrTail.trim() || `Exited with code ${code}`,
        });
      });
    });
  }

  async function runIsolatedPlatformIngestion(): Promise<{
    exitCode: number;
    error: string | null;
  }> {
    const ingestOutcome = await runPythonStep(
      ['src/live_ingestion/ingest_platforms.py', '--platform', 'all'],
      180_000,
    );
    if (ingestOutcome.exitCode !== 0) {
      return ingestOutcome;
    }
    const forecastOutcome = await runPythonStep(
      ['src/engines/run_break_to_forecast.py'],
      60_000,
    );
    if (forecastOutcome.exitCode !== 0) {
      return forecastOutcome;
    }
    return runPythonStep(['src/engines/score_forward_predictions.py'], 60_000);
  }

  function inspectLivePlatformHealth(): {
    stalePlatforms: string[];
    failedPlatforms: string[];
    stage3GatePassed: boolean | null;
  } {
    const regPath = path.join(
      __dirname,
      'cdc-chaos-repo/runs/live_vintages/platform_registry.json',
    );
    const btfPath = path.join(
      __dirname,
      'cdc-chaos-repo/runs/stage4/live_break_to_forecast.json',
    );
    const stalePlatforms: string[] = [];
    const failedPlatforms: string[] = [];
    let stage3GatePassed: boolean | null = null;
    try {
      if (fs.existsSync(regPath)) {
        const reg = JSON.parse(fs.readFileSync(regPath, 'utf8')) as {
          platforms?: Record<string, {status?: string}>;
        };
        for (const [plat, entry] of Object.entries(reg.platforms ?? {})) {
          if (entry?.status === 'STALE') stalePlatforms.push(plat);
          if (entry?.status === 'FAILED') failedPlatforms.push(plat);
        }
      }
    } catch {
      // Ignore parse failures here; exitCode / downstream state covers them
    }
    try {
      if (fs.existsSync(btfPath)) {
        const btf = JSON.parse(fs.readFileSync(btfPath, 'utf8')) as {
          stage3_gate_audit?: {passed?: boolean};
        };
        if (typeof btf.stage3_gate_audit?.passed === 'boolean') {
          stage3GatePassed = btf.stage3_gate_audit.passed;
        }
      }
    } catch {
      // Ignore parse failures
    }
    stalePlatforms.sort();
    failedPlatforms.sort();
    return {stalePlatforms, failedPlatforms, stage3GatePassed};
  }

  async function executeLiveRefreshInBackground(jobId: string) {
    try {
      const [refreshed, pyOutcome] = await Promise.all([
        refreshLiveExternalSources(__dirname),
        runIsolatedPlatformIngestion(),
      ]);
      if (liveRefreshJob.jobId !== jobId) return;
      liveRefreshJob.refreshMeta = refreshed.refreshMeta as unknown as Record<string, unknown>;
      liveRefreshJob.pythonIngestionExitCode = pyOutcome.exitCode;
      liveRefreshJob.finishedAt = new Date().toISOString();

      const health = inspectLivePlatformHealth();
      liveRefreshJob.stalePlatforms = health.stalePlatforms;
      liveRefreshJob.failedPlatforms = health.failedPlatforms;
      liveRefreshJob.stage3GatePassed = health.stage3GatePassed;

      const extTotal = Number(refreshed.refreshMeta.totalSources ?? 0);
      const extOk = Number(refreshed.refreshMeta.succeeded ?? 0);
      const externalPartial = extTotal > 0 && extOk < extTotal;

      if (pyOutcome.exitCode !== 0 || health.failedPlatforms.length > 0) {
        liveRefreshJob.status = 'failed';
        liveRefreshJob.error =
          pyOutcome.error ||
          `فشلت المنصات التالية: ${health.failedPlatforms.join(', ')}`;
      } else if (
        health.stalePlatforms.length > 0 ||
        health.stage3GatePassed === false ||
        externalPartial
      ) {
        const parts: string[] = [];
        if (health.stalePlatforms.length > 0) {
          parts.push(`منصات STALE (حُفظ LAST_GOOD): ${health.stalePlatforms.join(', ')}`);
        }
        if (externalPartial) {
          parts.push(`مزامنة المراجع الخارجية: ${extOk}/${extTotal}`);
        }
        if (health.stage3GatePassed === false) {
          parts.push('بوابة Stage 3 الحية لم تمر (تم خفض حالة التنبؤ)');
        }
        liveRefreshJob.status = 'partial_success';
        liveRefreshJob.error = parts.join(' · ');
      } else {
        liveRefreshJob.status = 'succeeded';
        liveRefreshJob.error = null;
      }
    } catch {
      if (liveRefreshJob.jobId !== jobId) return;
      liveRefreshJob.status = 'failed';
      liveRefreshJob.finishedAt = new Date().toISOString();
      liveRefreshJob.error = 'Background live refresh failed.';
    }
  }

  app.get('/api/live/unified', (_req, res) => {
    try {
      const payload = getUnifiedLiveState(__dirname);
      res.json({...payload, refreshJob: {...liveRefreshJob}});
    } catch {
      res.status(500).json({error: 'Failed to load unified observatory state.'});
    }
  });

  app.get('/api/state', (_req, res) => {
    try {
      const payload = getUnifiedLiveState(__dirname);
      res.setHeader('Cache-Control', 'no-store');
      res.json({...payload, refreshJob: {...liveRefreshJob}});
    } catch {
      res.status(500).json({error: 'Failed to load observatory state.'});
    }
  });

  app.get('/api/forecasts', (_req, res) => {
    try {
      const payload = getUnifiedLiveState(__dirname);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        generatedAt: payload.generatedAt,
        lastExternalRefresh: payload.lastExternalRefresh,
        livePlatforms: payload.livePlatforms,
        yahooBenchmarksManifest: payload.yahooBenchmarksManifest,
        externalSpecialistsManifest: payload.externalSpecialistsManifest,
        breakAnomalyLive: payload.breakAnomalyLive,
        liveBreakToForecast: payload.liveBreakToForecast,
        d3ForwardScorecard: payload.d3ForwardScorecard,
        rolling24mReplay: payload.rolling24mReplay,
        shortHorizonForecast: payload.shortHorizonForecast,
        predictiveValidityLedgers: payload.predictiveValidityLedgers,
        externalSpecialistsReport: payload.externalSpecialistsReport,
        tacticalEnsembleReport: payload.tacticalEnsembleReport,
        controlledAblationReport: payload.controlledAblationReport,
        frozenL5DeskReport: payload.frozenL5DeskReport,
        driftMonitorReport: payload.driftMonitorReport,
        shadowChangeProposals: payload.shadowChangeProposals,
        forwardPredictionsLog: payload.forwardPredictionsLog,
        liveDashboard: payload.layer1PhysicalBridges.liveDashboard,
        refreshJob: {...liveRefreshJob},
      });
    } catch {
      res.status(500).json({error: 'Failed to load forecast verification data.'});
    }
  });

  app.get('/api/proposals', (_req, res) => {
    try {
      const payload = getUnifiedLiveState(__dirname);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        proposals: payload.shadowChangeProposals ?? null,
      });
    } catch {
      res.status(500).json({ok: false, error: 'Failed to load shadow change proposals.'});
    }
  });

  app.post('/api/proposals/refresh', async (_req, res) => {
    try {
      const dm = await runPythonStep(['src/engines/run_drift_monitor.py'], 90_000);
      if (dm.exitCode !== 0) {
        res.status(500).json({ok: false, error: dm.error || 'Failed to run run_drift_monitor.py'});
        return;
      }
      const sp = await runPythonStep(['src/engines/run_shadow_change_proposals.py'], 120_000);
      if (sp.exitCode !== 0) {
        res.status(500).json({
          ok: false,
          error: sp.error || 'Failed to run run_shadow_change_proposals.py',
        });
        return;
      }
      const payload = getUnifiedLiveState(__dirname);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        refreshedAt: new Date().toISOString(),
        proposals: payload.shadowChangeProposals ?? null,
      });
    } catch {
      res.status(500).json({ok: false, error: 'Failed to refresh shadow change proposals.'});
    }
  });

  app.post('/api/forecasts/score', async (_req, res) => {
    try {
      const btfOutcome = await runPythonStep(
        ['src/engines/run_break_to_forecast.py'],
        60_000,
      );
      if (btfOutcome.exitCode !== 0) {
        res.status(500).json({
          ok: false,
          error: btfOutcome.error || 'Failed to run run_break_to_forecast.py',
        });
        return;
      }
      const scoreOutcome = await runPythonStep(
        ['src/engines/score_forward_predictions.py'],
        60_000,
      );
      if (scoreOutcome.exitCode !== 0) {
        res.status(500).json({
          ok: false,
          error: scoreOutcome.error || 'Failed to run score_forward_predictions.py',
        });
        return;
      }
      const shortOutcome = await runPythonStep(
        ['src/engines/run_short_horizon_forecast.py'],
        90_000,
      );
      if (shortOutcome.exitCode !== 0) {
        res.status(500).json({
          ok: false,
          error: shortOutcome.error || 'Failed to run run_short_horizon_forecast.py',
        });
        return;
      }
      const extOutcome = await runPythonStep(
        ['src/engines/external_specialists_adapter.py'],
        90_000,
      );
      if (extOutcome.exitCode !== 0) {
        res.status(500).json({
          ok: false,
          error: extOutcome.error || 'Failed to run external_specialists_adapter.py',
        });
        return;
      }
      const frozenOutcome = await runPythonStep(
        ['src/engines/run_frozen_l5_desk.py'],
        60_000,
      );
      if (frozenOutcome.exitCode !== 0) {
        res.status(500).json({
          ok: false,
          error: frozenOutcome.error || 'Failed to run run_frozen_l5_desk.py',
        });
        return;
      }
      await runPythonStep(['src/engines/run_drift_monitor.py'], 90_000);
      await runPythonStep(['src/engines/run_shadow_change_proposals.py'], 120_000);
      const payload = getUnifiedLiveState(__dirname);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        scoredAt: new Date().toISOString(),
        data: {
          generatedAt: payload.generatedAt,
          lastExternalRefresh: payload.lastExternalRefresh,
          livePlatforms: payload.livePlatforms,
          yahooBenchmarksManifest: payload.yahooBenchmarksManifest,
          externalSpecialistsManifest: payload.externalSpecialistsManifest,
          breakAnomalyLive: payload.breakAnomalyLive,
          liveBreakToForecast: payload.liveBreakToForecast,
          d3ForwardScorecard: payload.d3ForwardScorecard,
          rolling24mReplay: payload.rolling24mReplay,
          shortHorizonForecast: payload.shortHorizonForecast,
          predictiveValidityLedgers: payload.predictiveValidityLedgers,
          externalSpecialistsReport: payload.externalSpecialistsReport,
          tacticalEnsembleReport: payload.tacticalEnsembleReport,
          controlledAblationReport: payload.controlledAblationReport,
          frozenL5DeskReport: payload.frozenL5DeskReport,
          driftMonitorReport: payload.driftMonitorReport,
          forwardPredictionsLog: payload.forwardPredictionsLog,
          liveDashboard: payload.layer1PhysicalBridges.liveDashboard,
          refreshJob: {...liveRefreshJob},
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Forecast rescoring failed.',
      });
    }
  });

  app.get('/api/live/refresh/status', (_req, res) => {
    res.json({ok: true, job: {...liveRefreshJob}});
  });

  app.post('/api/live/refresh', (_req, res) => {
    if (liveRefreshJob.status === 'running') {
      res.status(202).json({
        ok: true,
        status: 'running',
        jobId: liveRefreshJob.jobId,
        startedAt: liveRefreshJob.startedAt,
        state: {...getUnifiedLiveState(__dirname), refreshJob: {...liveRefreshJob}},
      });
      return;
    }

    const jobId = crypto.randomUUID();
    liveRefreshJob.status = 'running';
    liveRefreshJob.jobId = jobId;
    liveRefreshJob.startedAt = new Date().toISOString();
    liveRefreshJob.finishedAt = null;
    liveRefreshJob.error = null;
    liveRefreshJob.pythonIngestionExitCode = null;
    liveRefreshJob.stalePlatforms = [];
    liveRefreshJob.failedPlatforms = [];
    liveRefreshJob.stage3GatePassed = null;

    void executeLiveRefreshInBackground(jobId);

    res.status(202).json({
      ok: true,
      status: 'running',
      jobId,
      startedAt: liveRefreshJob.startedAt,
      state: {...getUnifiedLiveState(__dirname), refreshJob: {...liveRefreshJob}},
    });
  });

  app.get('/api/export/analyst-dossier.zip', (_req, res) => {
    try {
      const files = collectAnalystDossierFiles(__dirname);
      const zipBuffer = buildZipArchive(files);
      try {
        fs.writeFileSync('/tmp/chaos_full_analyst_dossier_v2.zip', zipBuffer);
      } catch {
        // Backup copy to /tmp is best-effort
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="chaos_full_analyst_dossier_v2.zip"',
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(zipBuffer);
    } catch {
      res.status(500).json({error: 'Failed to generate analyst dossier archive.'});
    }
  });

  const GITHUB_CLIENT_ID =
    process.env.GITHUB_CLIENT_ID?.trim() || 'Ov23liKMHEcrSUrWSCCX';
  const GITHUB_REPO_OWNER = 'uniqueteamyemen';
  const GITHUB_REPO_NAME = 'CDC-CHAOS-Gemini';
  const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;
  const GITHUB_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

  const pendingOAuthStates = new Map<string, {createdAt: number}>();
  const pendingDeviceChallenges = new Map<
    string,
    {deviceCode: string; interval: number; expiresAt: number}
  >();
  const githubSessions = new Map<
    string,
    {githubToken: string; userLogin: string; expiresAt: number}
  >();

  function cleanupOAuthStores() {
    const now = Date.now();
    for (const [key, value] of pendingOAuthStates.entries()) {
      if (now - value.createdAt > OAUTH_STATE_TTL_MS) {
        pendingOAuthStates.delete(key);
      }
    }
    for (const [key, value] of pendingDeviceChallenges.entries()) {
      if (now > value.expiresAt) {
        pendingDeviceChallenges.delete(key);
      }
    }
    for (const [key, value] of githubSessions.entries()) {
      if (now > value.expiresAt) {
        githubSessions.delete(key);
      }
    }
  }

  function getAppBaseUrl(): string {
    const envUrl = process.env.APP_URL?.trim();
    if (envUrl && /^https?:\/\//i.test(envUrl)) {
      return envUrl.replace(/\/+$/, '');
    }
    const port = Number(process.env.PORT) || 3000;
    return `http://localhost:${port}`;
  }

  function getBearerSessionId(req: express.Request): string | null {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) return null;
    const token = auth.slice('Bearer '.length).trim();
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    return token;
  }

  function resolveAuthorizedGithubToken(req: express.Request): {
    token: string | null;
    userLogin: string | null;
    via: 'session' | null;
  } {
    cleanupOAuthStores();
    const sessionId = getBearerSessionId(req);
    if (sessionId) {
      const session = githubSessions.get(sessionId);
      if (session && session.expiresAt > Date.now()) {
        return {
          token: session.githubToken,
          userLogin: session.userLogin,
          via: 'session',
        };
      }
    }
    return {token: null, userLogin: null, via: null};
  }

  async function fetchGithubUserLogin(accessToken: string): Promise<string | null> {
    try {
      const userRes = await fetch('https://api.github.com/user', {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${accessToken}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'CDC-CHAOS-Workbench',
        },
      });
      if (!userRes.ok) return null;
      const userData = (await userRes.json()) as {login?: string};
      return typeof userData.login === 'string' ? userData.login : null;
    } catch {
      return null;
    }
  }

  app.get('/api/auth/github/url', (_req, res) => {
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientSecret) {
      res.status(400).json({
        error:
          'GITHUB_CLIENT_SECRET is not configured in server environment. Use Device Flow instead.',
      });
      return;
    }

    cleanupOAuthStores();
    const state = crypto.randomBytes(24).toString('hex');
    pendingOAuthStates.set(state, {createdAt: Date.now()});

    const redirectUri = `${getAppBaseUrl()}/auth/callback`;
    const params = new URLSearchParams({
      client_id: GITHUB_CLIENT_ID,
      redirect_uri: redirectUri,
      scope: 'public_repo workflow',
      state,
    });

    res.json({
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    });
  });

  const handleGithubOAuthCallback = async (
    req: express.Request,
    res: express.Response,
  ) => {
    cleanupOAuthStores();
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();

    if (!code || !state || !pendingOAuthStates.has(state)) {
      res.status(400).send(
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px"><p>Invalid or expired OAuth state. Please close this window and try connecting again.</p></body></html>',
      );
      return;
    }
    pendingOAuthStates.delete(state);

    if (!clientSecret) {
      res.status(500).send(
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px"><p>GitHub OAuth client secret is not configured on the server.</p></body></html>',
      );
      return;
    }

    try {
      const redirectUri = `${getAppBaseUrl()}/auth/callback`;
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'CDC-CHAOS-Workbench',
        },
        body: JSON.stringify({
          client_id: GITHUB_CLIENT_ID,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      });

      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        error?: string;
      };
      if (!tokenRes.ok || !tokenData.access_token) {
        res.status(400).send(
          '<!doctype html><html><body style="font-family:sans-serif;padding:24px"><p>GitHub authorization could not be completed. Please close this window and retry.</p></body></html>',
        );
        return;
      }

      const userLogin =
        (await fetchGithubUserLogin(tokenData.access_token)) ?? 'github-user';
      const sessionId = crypto.randomBytes(32).toString('hex');
      githubSessions.set(sessionId, {
        githubToken: tokenData.access_token,
        userLogin,
        expiresAt: Date.now() + GITHUB_SESSION_TTL_MS,
      });

      const targetOrigin = new URL(getAppBaseUrl()).origin;
      const safePayload = JSON.stringify({
        type: 'OAUTH_AUTH_SUCCESS',
        sessionId,
        userLogin,
      }).replace(/</g, '\\u003c');
      const safeTargetOrigin = JSON.stringify(targetOrigin).replace(/</g, '\\u003c');

      res.send(`<!doctype html>
<html>
  <body style="font-family:sans-serif;padding:24px">
    <script>
      if (window.opener) {
        window.opener.postMessage(${safePayload}, ${safeTargetOrigin});
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
    <p>Authentication successful. You can close this window.</p>
  </body>
</html>`);
    } catch {
      res.status(500).send(
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px"><p>Unexpected error while completing GitHub sign-in.</p></body></html>',
      );
    }
  };

  app.get(['/auth/callback', '/auth/callback/'], handleGithubOAuthCallback);

  app.post('/api/auth/github/device', async (_req, res) => {
    cleanupOAuthStores();
    try {
      const ghRes = await fetch('https://github.com/login/device/code', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'CDC-CHAOS-Workbench',
        },
        body: new URLSearchParams({
          client_id: GITHUB_CLIENT_ID,
          scope: 'public_repo workflow',
        }).toString(),
      });

      const data = (await ghRes.json()) as {
        device_code?: string;
        user_code?: string;
        verification_uri?: string;
        expires_in?: number;
        interval?: number;
        error?: string;
        error_description?: string;
      };

      if (
        !ghRes.ok ||
        !data.device_code ||
        !data.user_code ||
        !data.verification_uri ||
        !data.verification_uri.startsWith('https://github.com/')
      ) {
        res.status(400).json({
          error:
            data.error_description ||
            data.error ||
            'Failed to initialize GitHub Device Flow.',
        });
        return;
      }

      const challengeId = crypto.randomBytes(24).toString('hex');
      const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 900;
      const interval = typeof data.interval === 'number' ? data.interval : 5;

      pendingDeviceChallenges.set(challengeId, {
        deviceCode: data.device_code,
        interval,
        expiresAt: Date.now() + expiresIn * 1000,
      });

      res.json({
        challengeId,
        userCode: data.user_code,
        verificationUri: data.verification_uri,
        expiresIn,
        interval,
      });
    } catch {
      res.status(502).json({error: 'Unable to reach GitHub authentication service.'});
    }
  });

  app.post('/api/auth/github/device/poll', async (req, res) => {
    cleanupOAuthStores();
    const challengeId =
      req.body && typeof req.body.challengeId === 'string'
        ? req.body.challengeId.trim()
        : '';

    if (!/^[a-f0-9]{48}$/.test(challengeId)) {
      res.status(400).json({status: 'invalid', error: 'Invalid verification challenge.'});
      return;
    }

    const challenge = pendingDeviceChallenges.get(challengeId);
    if (!challenge || challenge.expiresAt <= Date.now()) {
      pendingDeviceChallenges.delete(challengeId);
      res.status(410).json({status: 'expired', error: 'Verification code expired.'});
      return;
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'CDC-CHAOS-Workbench',
        },
        body: new URLSearchParams({
          client_id: GITHUB_CLIENT_ID,
          device_code: challenge.deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }).toString(),
      });

      const data = (await tokenRes.json()) as {
        access_token?: string;
        error?: string;
        interval?: number;
      };

      if (data.access_token) {
        pendingDeviceChallenges.delete(challengeId);
        const userLogin =
          (await fetchGithubUserLogin(data.access_token)) ?? 'github-user';
        const sessionId = crypto.randomBytes(32).toString('hex');
        githubSessions.set(sessionId, {
          githubToken: data.access_token,
          userLogin,
          expiresAt: Date.now() + GITHUB_SESSION_TTL_MS,
        });
        res.json({status: 'authorized', sessionId, userLogin});
        return;
      }

      if (data.error === 'authorization_pending') {
        res.json({status: 'pending'});
        return;
      }

      if (data.error === 'slow_down') {
        const nextInterval =
          typeof data.interval === 'number'
            ? data.interval
            : challenge.interval + 5;
        challenge.interval = nextInterval;
        res.json({status: 'slow_down', interval: nextInterval});
        return;
      }

      if (data.error === 'expired_token') {
        pendingDeviceChallenges.delete(challengeId);
        res.status(410).json({status: 'expired', error: 'Verification code expired.'});
        return;
      }

      if (data.error === 'access_denied') {
        pendingDeviceChallenges.delete(challengeId);
        res.status(403).json({status: 'denied', error: 'GitHub authorization was cancelled.'});
        return;
      }

      res.status(400).json({
        status: 'error',
        error: data.error || 'Failed to verify GitHub authorization.',
      });
    } catch {
      res.status(502).json({status: 'error', error: 'Network error polling GitHub.'});
    }
  });

  app.post('/api/auth/github/logout', (req, res) => {
    const sessionId = getBearerSessionId(req);
    if (sessionId) {
      githubSessions.delete(sessionId);
    }
    res.json({ok: true});
  });

  app.get('/api/github/status', (req, res) => {
    const auth = resolveAuthorizedGithubToken(req);
    const popupOAuthReady = Boolean(process.env.GITHUB_CLIENT_SECRET?.trim());
    const deviceFlowReady = Boolean(GITHUB_CLIENT_ID);

    res.json({
      configured: Boolean(auth.token) || popupOAuthReady || deviceFlowReady,
      tokenReady: false,
      popupOAuthReady,
      deviceFlowReady,
      connected: Boolean(auth.token),
      userLogin: auth.userLogin,
      repo: `${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`,
    });
  });

  app.get('/api/github/actions', async (req, res) => {
    const auth = resolveAuthorizedGithubToken(req);
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'CDC-CHAOS-Workbench',
    };
    if (auth.token) {
      headers.Authorization = `Bearer ${auth.token}`;
    }

    try {
      const [runsRes, workflowsRes] = await Promise.all([
        fetch(
          `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/actions/runs?per_page=8`,
          {headers},
        ),
        fetch(
          `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/actions/workflows`,
          {headers},
        ),
      ]);

      const runsData = runsRes.ok
        ? ((await runsRes.json()) as {
            workflow_runs?: Array<{
              id: number;
              workflow_id?: number;
              name: string;
              path?: string;
              status: string;
              conclusion: string | null;
              event: string;
              html_url: string;
              created_at: string;
              updated_at: string;
              head_sha: string;
              actor?: {login?: string};
            }>;
          })
        : {workflow_runs: []};

      const wfData = workflowsRes.ok
        ? ((await workflowsRes.json()) as {
            workflows?: Array<{
              id: number;
              name: string;
              path: string;
              state: string;
              html_url: string;
            }>;
          })
        : {workflows: []};

      const wfPathById = new Map((wfData.workflows ?? []).map((w) => [w.id, w.path]));

      res.json({
        ok: true,
        repoUrl: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/actions`,
        workflows: wfData.workflows ?? [],
        runs: (runsData.workflow_runs ?? []).map((r) => ({
          id: r.id,
          workflowId: r.workflow_id ?? null,
          name: r.name,
          path: r.path ?? (r.workflow_id ? wfPathById.get(r.workflow_id) ?? '' : ''),
          status: r.status,
          conclusion: r.conclusion,
          event: r.event,
          htmlUrl: r.html_url,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          headSha: r.head_sha?.slice(0, 7) ?? '',
          actor: r.actor?.login ?? 'github-actions',
        })),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(502).json({ok: false, error: `Failed to fetch GitHub Actions: ${message}`});
    }
  });

  app.post('/api/github/sync', async (req, res) => {
    const auth = resolveAuthorizedGithubToken(req);
    const token = auth.token;
    if (!token) {
      res.status(401).json({
        error: 'يرجى ربط حساب GitHub عبر OAuth أولاً قبل تنفيذ المزامنة المباشرة.',
      });
      return;
    }

    const owner = GITHUB_REPO_OWNER;
    const repo = GITHUB_REPO_NAME;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'CDC-CHAOS-Gemini-Workbench',
      'Content-Type': 'application/json',
    };

    try {
      const allFiles = collectFullGeminiRepoDiskFiles();

      // 1. Get main branch ref
      const refRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/main`,
        {headers},
      );
      if (!refRes.ok) {
        const detail = await refRes.text();
        res.status(refRes.status).json({error: `Failed to read main branch: ${detail}`});
        return;
      }
      const refData = (await refRes.json()) as {object: {sha: string}};
      const baseCommitSha = refData.object.sha;

      // 2. Get base commit tree
      const commitRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/commits/${baseCommitSha}`,
        {headers},
      );
      if (!commitRes.ok) {
        const detail = await commitRes.text();
        res.status(commitRes.status).json({error: `Failed to read base commit: ${detail}`});
        return;
      }
      const commitData = (await commitRes.json()) as {tree: {sha: string}};

      const isBinaryBuffer = (filePath: string, buf: Buffer): boolean => {
        if (/\.(xlsx|xls|zip|png|jpg|jpeg|webp|ico|pdf|pyc|bin|woff2?)$/i.test(filePath)) {
          return true;
        }
        return buf.includes(0);
      };

      const pushFiles = async (targetFiles: typeof allFiles) => {
        const treeEntries: Array<
          | {path: string; mode: '100644'; type: 'blob'; content: string}
          | {path: string; mode: '100644'; type: 'blob'; sha: string}
        > = [];

        for (const f of targetFiles) {
          if (isBinaryBuffer(f.path, f.content)) {
            const blobRes = await fetch(
              `https://api.github.com/repos/${owner}/${repo}/git/blobs`,
              {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  content: f.content.toString('base64'),
                  encoding: 'base64',
                }),
              },
            );
            if (!blobRes.ok) {
              const detail = await blobRes.text();
              return {ok: false as const, status: blobRes.status, detail};
            }
            const blobData = (await blobRes.json()) as {sha: string};
            treeEntries.push({
              path: f.path,
              mode: '100644',
              type: 'blob',
              sha: blobData.sha,
            });
          } else {
            treeEntries.push({
              path: f.path,
              mode: '100644',
              type: 'blob',
              content: f.content.toString('utf8'),
            });
          }
        }

        const treeRes = await fetch(
          `https://api.github.com/repos/${owner}/${repo}/git/trees`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              base_tree: commitData.tree.sha,
              tree: treeEntries,
            }),
          },
        );
        if (!treeRes.ok) {
          const detail = await treeRes.text();
          return {ok: false as const, status: treeRes.status, detail};
        }
        const treeData = (await treeRes.json()) as {sha: string};

        const newCommitRes = await fetch(
          `https://api.github.com/repos/${owner}/${repo}/git/commits`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              message:
                'CDC-CHAOS-Gemini full repository sync (web UI, Express API, CI workflows & Stage 3-4 engines)',
              tree: treeData.sha,
              parents: [baseCommitSha],
            }),
          },
        );
        if (!newCommitRes.ok) {
          const detail = await newCommitRes.text();
          return {ok: false as const, status: newCommitRes.status, detail};
        }
        const newCommitData = (await newCommitRes.json()) as {
          sha: string;
          html_url: string;
        };

        const updateRefRes = await fetch(
          `https://api.github.com/repos/${owner}/${repo}/git/refs/heads/main`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({sha: newCommitData.sha}),
          },
        );
        if (!updateRefRes.ok) {
          const detail = await updateRefRes.text();
          return {ok: false as const, status: updateRefRes.status, detail};
        }
        return {
          ok: true as const,
          commitSha: newCommitData.sha,
          commitUrl: newCommitData.html_url,
          filesCount: targetFiles.length,
          files: targetFiles.map((f) => f.path),
        };
      };

      let result = await pushFiles(allFiles);
      let workflowFilesPendingScope = false;

      if (!result.ok && result.detail.toLowerCase().includes('workflow')) {
        const nonWorkflowFiles = allFiles.filter(
          (f) => !f.path.startsWith('.github/workflows/') && !f.path.includes('/.github/workflows/'),
        );
        result = await pushFiles(nonWorkflowFiles);
        workflowFilesPendingScope = true;
      }

      if (!result.ok) {
        res.status(result.status).json({error: result.detail});
        return;
      }

      res.json({
        ok: true,
        commitSha: result.commitSha,
        commitUrl: result.commitUrl,
        filesCount: result.filesCount,
        files: result.files,
        workflowFilesPendingScope,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(500).json({error: `GitHub sync error: ${message}`});
    }
  });

  app.post('/api/agents/verify', async (_req, res) => {
    try {
      const repoDir = path.resolve(__dirname, 'cdc-chaos-repo');
      const role01Url = pathToFileURL(
        path.join(repoDir, 'src/agents/role01_data_intake.mjs'),
      ).href;
      const handoverUrl = pathToFileURL(
        path.join(repoDir, 'src/agents/handover_contract.mjs'),
      ).href;
      const role02Url = pathToFileURL(
        path.join(repoDir, 'src/agents/role02_structural_analyst.mjs'),
      ).href;

      const {runRole01IntakePipeline, ROLE01_SKILLS} = (await import(role01Url)) as {
        runRole01IntakePipeline: (input: Record<string, unknown>) => Record<string, unknown>;
        ROLE01_SKILLS: Array<{id: string; nameAr: string; nameEn: string; purposeAr: string}>;
      };
      const {validateHandoverBundle} = (await import(handoverUrl)) as {
        validateHandoverBundle: (bundle: Record<string, unknown>) => {passed: boolean; errors: string[]};
      };
      const {runRole02AnalysisPipeline, ROLE02_SKILLS} = (await import(role02Url)) as {
        runRole02AnalysisPipeline: (
          bundle: Record<string, unknown>,
          spec: Record<string, unknown>,
        ) => Record<string, unknown>;
        ROLE02_SKILLS: Array<{id: string; nameAr: string; nameEn: string; purposeAr: string}>;
      };

      const decisionTime = '2026-10-15T00:00:00Z';
      const intakeResult = runRole01IntakePipeline({
        bundle_id: 'BND-VERIFY-SOM-BAY-001',
        adr_id: 'ADR-0001',
        run_id: 'RUN-CONTRACT-VERIFY-001',
        created_at: decisionTime,
        target_bbox: {lat_min: 0.5, lat_max: 4.5, lon_min: 41.5, lon_max: 45.5},
        dataset_inputs: [
          {
            dataset_id: 'DS-CHIRPS-2026-09',
            source_id: 'CHIRPS',
            series_id: 'PRECIP-DEKAD',
            vintage_id: 'CHIRPS-2.0-FINAL-2026-09',
            source_uri: 'https://data.chc.ucsb.edu/products/CHIRPS-2.0/',
            decision_time: decisionTime,
            temporal_coverage: '2026-09',
            spatial_bounds: {lat_min: 0.5, lat_max: 4.5, lon_min: 41.5, lon_max: 45.5},
            upstream_root_ids: ['CHIRPS-RAW-SAT-GAUGE'],
            raw_payload: {dekad1_mm: 4.2, dekad2_mm: 3.1, dekad3_mm: 5.0},
          },
          {
            dataset_id: 'DS-FEWS-2026-10',
            source_id: 'FEWS-NET',
            series_id: 'IPC-PHASE',
            vintage_id: 'FEWS-SOM-2026-10',
            source_uri: 'https://fews.net/east-africa/somalia',
            decision_time: decisionTime,
            temporal_coverage: '2026-09',
            spatial_bounds: {lat_min: 0.5, lat_max: 4.5, lon_min: 41.5, lon_max: 45.5},
            upstream_root_ids: ['CHIRPS-RAW-SAT-GAUGE', 'FSNAU-FIELD-SURVEY'],
            raw_payload: {geo: 'SOM-BAY', current_phase: 2, ml1_phase: 3},
          },
        ],
        spatial_grids: [
          {
            dataset_id: 'DS-CHIRPS-2026-09',
            format: 'GeoTIFF',
            crs: 'EPSG:4326',
            unit: 'mm_per_dekad',
            cadence: 'dekad',
            bbox: {lat_min: -5, lat_max: 12, lon_min: 38, lon_max: 52},
            missing_cell_ratio: 0.05,
          },
          {
            dataset_id: 'DS-FEWS-2026-10',
            format: 'IPC_Polygon',
            crs: 'EPSG:4326',
            unit: 'ipc_phase',
            cadence: 'quarterly',
            bbox: {lat_min: 0, lat_max: 6, lon_min: 40, lon_max: 47},
            missing_cell_ratio: 0,
          },
        ],
        raw_records: [
          {
            record_id: 'rec-chirps-ok',
            source_id: 'CHIRPS',
            series_id: 'PRECIP-DEKAD',
            geo_id: 'SOM-BAY',
            reference_period: '2026-09',
            value: 12.3,
            unit: 'mm_per_dekad',
            is_imputed: false,
            vintage_id: 'CHIRPS-2.0-FINAL-2026-09',
            source_uri: 'https://data.chc.ucsb.edu/products/CHIRPS-2.0/',
            ingest_run_id: 'RUN-CONTRACT-VERIFY-001',
            epistemic_status: 'verified',
            time: {
              event_time: '2026-09-01T00:00:00Z',
              reference_period: '2026-09',
              published_at: '2026-10-03T00:00:00Z',
              first_seen_at: '2026-10-03T01:00:00Z',
              ingested_at: '2026-10-03T02:00:00Z',
              revised_at: null,
              decision_time: decisionTime,
            },
          },
          {
            record_id: 'rec-fews-ok',
            source_id: 'FEWS-NET',
            series_id: 'IPC-PHASE',
            geo_id: 'SOM-BAY',
            reference_period: '2026-09',
            value: 2,
            unit: 'ipc_phase',
            is_imputed: false,
            vintage_id: 'FEWS-SOM-2026-10',
            source_uri: 'https://fews.net/east-africa/somalia',
            ingest_run_id: 'RUN-CONTRACT-VERIFY-001',
            epistemic_status: 'verified',
            time: {
              event_time: '2026-09-01T00:00:00Z',
              reference_period: '2026-09',
              published_at: '2026-10-08T00:00:00Z',
              first_seen_at: '2026-10-08T01:00:00Z',
              ingested_at: '2026-10-08T02:00:00Z',
              revised_at: null,
              decision_time: decisionTime,
            },
          },
          {
            record_id: 'rec-imputed-trap',
            source_id: 'CHIRPS',
            series_id: 'PRECIP-DEKAD',
            geo_id: 'SOM-BAY',
            reference_period: '2026-08',
            value: 19.5,
            unit: 'mm_per_dekad',
            is_imputed: true,
            vintage_id: 'CHIRPS-2.0-FINAL-2026-09',
            source_uri: 'https://data.chc.ucsb.edu/products/CHIRPS-2.0/',
            ingest_run_id: 'RUN-CONTRACT-VERIFY-001',
            epistemic_status: 'hypothesis',
            time: {
              event_time: '2026-08-01T00:00:00Z',
              reference_period: '2026-08',
              published_at: '2026-09-03T00:00:00Z',
              first_seen_at: '2026-09-03T01:00:00Z',
              ingested_at: '2026-09-03T02:00:00Z',
              revised_at: null,
              decision_time: decisionTime,
            },
          },
          {
            record_id: 'rec-lookahead-trap',
            source_id: 'FEWS-NET',
            series_id: 'IPC-PHASE',
            geo_id: 'SOM-BAY',
            reference_period: '2026-10',
            value: 3,
            unit: 'ipc_phase',
            is_imputed: false,
            vintage_id: 'FEWS-SOM-2026-10',
            source_uri: 'https://fews.net/east-africa/somalia',
            ingest_run_id: 'RUN-CONTRACT-VERIFY-001',
            epistemic_status: 'verified',
            time: {
              event_time: '2026-10-01T00:00:00Z',
              reference_period: '2026-10',
              published_at: '2026-11-05T00:00:00Z',
              first_seen_at: '2026-11-05T01:00:00Z',
              ingested_at: '2026-11-05T02:00:00Z',
              revised_at: null,
              decision_time: decisionTime,
            },
          },
        ],
        raw_reserves: [
          {
            reserve_id: 'res-som-bay-now',
            system_id: 'SOM-BAY',
            measured_capacity: 1000,
            current_level: 320,
            unit: 'MT',
            measurement_method: 'audited_stock',
            is_imputed: false,
            as_of_record: {
              record_id: 'r-res-now',
              source_id: 'FEWS-NET',
              series_id: 'HOUSEHOLD-GRAIN-BUFFER',
              geo_id: 'SOM-BAY',
              reference_period: '2026-09',
              value: 320,
              unit: 'MT',
              is_imputed: false,
              vintage_id: 'FEWS-SOM-2026-10',
              source_uri: 'https://fews.net/east-africa/somalia',
              raw_sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
              ingest_run_id: 'RUN-CONTRACT-VERIFY-001',
              epistemic_status: 'verified',
              time: {
                event_time: '2026-09-15T00:00:00Z',
                reference_period: '2026-09',
                published_at: '2026-10-08T00:00:00Z',
                first_seen_at: '2026-10-08T01:00:00Z',
                ingested_at: '2026-10-08T02:00:00Z',
                revised_at: null,
                decision_time: decisionTime,
              },
            },
          },
        ],
        prelim_records: [
          {
            series_id: 'PRECIP-DEKAD',
            geo_id: 'SOM-BAY',
            reference_period: '2026-09',
            value: 14.0,
            vintage_id: 'CHIRPS-PRELIM',
          },
        ],
        final_records: [
          {
            series_id: 'PRECIP-DEKAD',
            geo_id: 'SOM-BAY',
            reference_period: '2026-09',
            value: 12.3,
            vintage_id: 'CHIRPS-FINAL',
          },
        ],
      });

      const bundle = intakeResult.bundle as Record<string, unknown>;
      const handoverCheck = validateHandoverBundle(bundle);
      const role02Result = runRole02AnalysisPipeline(bundle, {
        fragility_threshold: 0.5,
        physical_bound_spec: {
          S_0: 320,
          H: 150,
          I_max: 200,
          E: 0,
          L: 70,
          demand_floor: 750,
          is_imputed: false,
        },
        claims: [
          {source_id: 'CHIRPS', polarity: 'support'},
          {source_id: 'FEWS-NET', polarity: 'support'},
        ],
        falsification_spec: {
          adr_status: 'proposed',
          baseline_model: 'Persistence + ML1',
          min_folds: 2,
          min_transitions: 5,
          kill_gate_min_bss: 0,
          folds_observations: [
            {
              fold_id: 'F1',
              train_end: '2020-01-01T00:00:00Z',
              eval_start: '2020-04-01T00:00:00Z',
              eval_end: '2020-07-01T00:00:00Z',
              predictions: [
                {p_candidate: 0.8, p_baseline: 0.4, actual: 1},
                {p_candidate: 0.75, p_baseline: 0.45, actual: 1},
                {p_candidate: 0.2, p_baseline: 0.4, actual: 0},
              ],
            },
            {
              fold_id: 'F2',
              train_end: '2021-01-01T00:00:00Z',
              eval_start: '2021-04-01T00:00:00Z',
              eval_end: '2021-07-01T00:00:00Z',
              predictions: [
                {p_candidate: 0.85, p_baseline: 0.5, actual: 1},
                {p_candidate: 0.78, p_baseline: 0.5, actual: 1},
                {p_candidate: 0.82, p_baseline: 0.45, actual: 1},
              ],
            },
          ],
        },
      });

      const tapOutput = execFileSync(
        'node',
        ['--test', 'tests/agents_v0_contract.test.mjs'],
        {cwd: repoDir, encoding: 'utf8'},
      );

      res.json({
        ok: true,
        epistemicNote: 'Synthetic Boundary Contract Test — NOT Empirical SOM-BAY D3 Proof',
        verifiedAt: new Date().toISOString(),
        role01SkillsCount: ROLE01_SKILLS.length,
        role02SkillsCount: ROLE02_SKILLS.length,
        intakeSummary: intakeResult.summary,
        quarantine: intakeResult.quarantine,
        blindSpots: bundle.blind_spots,
        handoverCheck,
        role02Result,
        tapOutput,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      res.status(500).json({ok: false, error: `Agent verification failed: ${message}`});
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`CDC-CHAOS server running on http://0.0.0.0:${port}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start CDC-CHAOS server:', err);
  process.exit(1);
});
