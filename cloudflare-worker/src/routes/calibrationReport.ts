import {
  loadVerifiedDatasetFromD1,
  type D1DatabaseLike,
} from '../../../src/analytics/d1SignalStore';
import { runWalkForwardEvaluation } from '../../../src/analytics/signalEvaluator';

export async function handleCalibrationReportRequest(
  db: D1DatabaseLike
): Promise<Response> {
  const dataset = await loadVerifiedDatasetFromD1(db);
  const report = runWalkForwardEvaluation(dataset, {
    trainDays: 30,
    testDays: 7,
  });

  return new Response(JSON.stringify(report), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
