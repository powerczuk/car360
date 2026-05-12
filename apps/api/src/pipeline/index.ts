/**
 * Pipeline dispatcher: picks stub or real based on STUB_PIPELINE env. Both
 * implementations honour the same contract: emit progress via publishEvent,
 * write outputs to /data/outputs/{jobId}/, return normally on success or throw
 * to indicate failure.
 */
import { config } from '../config.js';
import { runStubPipeline } from './stub.js';
import { runRealPipeline } from './real.js';

export interface PipelineContext {
  jobId: string;
  uploadDir: string;
  outputDir: string;
}

export async function runPipeline(ctx: PipelineContext): Promise<void> {
  if (config.STUB_PIPELINE) {
    await runStubPipeline(ctx);
  } else {
    await runRealPipeline(ctx);
  }
}
