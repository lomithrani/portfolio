// Must stay the first import: validates the environment before any other
// module reads its configuration
import { env } from './env';
import mongoose from 'mongoose';
import { app } from './app';
import { describeTelemetry, shutdownTelemetry } from './instrumentation';
import { logger } from './services/logger';
import { formatListenUrl, listenWithFallback } from './services/listen';
import { startMemoryDiagnostics } from './services/memoryDiagnostics';
import { createShutdown } from './services/shutdown';
import { describeResumeImport } from './services/resumeImport';
import { describeJobImport } from './services/jobImport';
import { describeCommute } from './services/commute';
import { describeStepSuggestions } from './services/stepSuggestions';
import { describeFeedback } from './services/feedback';
import { describeSkillClassification, startSkillClassification } from './services/skillClassificationJob';
import { describeProposalEmails, startProposalEmails } from './services/proposalEmails';
import { registerSiteMetrics } from './services/siteMetrics';

export { app };
export type { Portfolio } from './app';

// Safety net: a promise nobody awaited must show up in the logs (and in
// Grafana when telemetry is on), not only as a stray stderr line
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined
  });
});

mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
mongoose.connection.on('error', (error: Error) =>
  logger.error('MongoDB connection error', { error: error.message })
);

await mongoose.connect(env.MONGO_URL);

const host = listenWithFallback(app, {
  host: env.HOST,
  hostExplicit: env.hostExplicit,
  port: env.PORT,
  tls: env.TLS_PASSPHRASE ? {
    cert: Bun.file('./cert.pem'),
    key: Bun.file('./key.pem'),
    passphrase: env.TLS_PASSPHRASE
  } : undefined,
  onFallback: () => logger.warn(`IPv6 is unavailable on this host, listening on 0.0.0.0 instead of '${env.HOST}' (set HOST to choose)`)
});

logger.info(`Running at ${formatListenUrl(host, app.server!.port ?? env.PORT, !!env.TLS_PASSPHRASE)}`, {
  allowedDomains: env.ALLOWED_DOMAINS.join(', '),
  telemetry: describeTelemetry(env),
  resumeImport: describeResumeImport(env),
  jobImport: describeJobImport(env),
  stepSuggestions: describeStepSuggestions(env),
  feedback: describeFeedback(env),
  skillClassification: describeSkillClassification(env),
  proposalEmails: describeProposalEmails(env),
  travelTimes: describeCommute(),
  // Path 2 (CLAUDE.md, Matching): off, its routes answer 404. How many reviewers, never who
  matching: env.matchingEnabled
    ? `on (${env.matchingReviewers.size} job ${env.matchingReviewers.size === 1 ? 'reviewer' : 'reviewers'})`
    : 'off (MATCHING is not true)'
});

// The number of portfolios, accounts... as a metric (read at each export, only while metrics are on)
registerSiteMetrics();

// 'memory' log line at startup, then every MEMORY_LOG_INTERVAL_MS
const stopMemoryDiagnostics = startMemoryDiagnostics(env.MEMORY_LOG_INTERVAL_MS);

// The skill catalogue's background job: has Claude classify the skills not classified yet, every
// SKILL_CLASSIFICATION_INTERVAL_MS and shortly after a save (off without ANTHROPIC_API_KEY)
const stopSkillClassification = startSkillClassification(env.SKILL_CLASSIFICATION_INTERVAL_MS);

// The emails that tell portfolio owners of new proposals (off without BREVO_API_KEY)
const stopProposalEmails = startProposalEmails();

// See services/shutdown.ts. A second signal of the same kind exits immediately.
const shutdown = createShutdown({
  steps: [
    { name: 'memory diagnostics', run: stopMemoryDiagnostics },
    // Before MongoDB closes: no sweep starts, and one under way gets a moment to save what it has
    { name: 'skill classification', run: stopSkillClassification },
    { name: 'HTTP server', run: () => app.stop() },
    // After the last request, before MongoDB closes: what is not sent is by the next process
    { name: 'proposal emails', run: stopProposalEmails },
    { name: 'MongoDB', run: () => mongoose.disconnect() },
    // A hung OTLP endpoint must not eat the whole shutdown window
    { name: 'telemetry', run: shutdownTelemetry, timeoutMs: 3_000 }
  ]
});

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));
