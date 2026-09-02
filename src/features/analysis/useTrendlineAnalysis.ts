import { useEffect, useMemo, useRef, useState } from "react";
import {
  AutoTrendlineWorkerController,
  type EngineOutput,
} from "@/spidertrend-auto-trendline";
import {
  emptyTrendlineOutput,
  trendlineAnalysisFromOutput,
  type TrendlineAnalysis,
  type TrendlineAnalysisRequest,
} from "./trendlineAnalysis";
import {
  prepareTrendlineWorkerAnalysis,
  safeSynchronousTrendlineOutput,
} from "./trendlineWorkerAnalysis";

interface PublishedTrendlineOutput {
  requestKey: string;
  output: EngineOutput;
}

function createWorkerController(): AutoTrendlineWorkerController {
  const worker = new Worker(
    new URL("../../spidertrend-auto-trendline/runtime/worker.ts", import.meta.url),
    { type: "module", name: "auto-trendline" },
  );
  return new AutoTrendlineWorkerController(worker);
}

function prepareNativeTrendlineRequest(
  symbol: string,
  timeframe: string,
  tickSize: number,
  klines: TrendlineAnalysisRequest["klines"],
  drawingInput: TrendlineAnalysisRequest["drawingInput"],
  analysisType: TrendlineAnalysisRequest["analysisType"],
) {
  return prepareTrendlineWorkerAnalysis({ symbol, timeframe, tickSize, klines, drawingInput, analysisType });
}

/**
 * Runs the closed-bar trendline engine off the main thread when module workers
 * are available. The return type remains synchronous for dashboard consumers:
 * while a new request is in flight it returns a correctly identified empty
 * snapshot, never the previous market/timeframe's output.
 */
export function useTrendlineAnalysis(request: TrendlineAnalysisRequest): TrendlineAnalysis {
  const workerSupported = typeof Worker === "function";
  const candidatePrepared = useMemo(
    () => prepareNativeTrendlineRequest(
      request.symbol,
      request.timeframe,
      request.tickSize,
      request.klines,
      request.drawingInput,
      request.analysisType,
    ),
    [request.analysisType, request.drawingInput, request.klines, request.symbol, request.tickSize, request.timeframe],
  );
  // A live ticker/forming-bar or external-confluence update can supply a new
  // request object without changing closed-bar engine input. Reuse the prior
  // prepared object for that same identity so the worker is not needlessly
  // cancelled and re-run.
  const preparedCache = useRef(candidatePrepared);
  if (preparedCache.current.key !== candidatePrepared.key) {
    preparedCache.current = candidatePrepared;
  }
  const prepared = preparedCache.current;
  const [workerFailed, setWorkerFailed] = useState(false);
  const [published, setPublished] = useState<PublishedTrendlineOutput | null>(null);
  const controllerRef = useRef<AutoTrendlineWorkerController | null>(null);

  const pendingOutput = useMemo(
    () => emptyTrendlineOutput(
      prepared.input.symbol,
      prepared.input.timeframe,
      prepared.closedCandleCount,
      "AUTO_TRENDLINE_WORKER_PENDING",
    ),
    [prepared],
  );
  const synchronousFallbackOutput = useMemo(
    () => (!workerSupported || workerFailed
      ? safeSynchronousTrendlineOutput(prepared)
      : null),
    [prepared, workerFailed, workerSupported],
  );

  useEffect(() => () => {
    controllerRef.current?.dispose();
    controllerRef.current = null;
  }, []);

  useEffect(() => {
    if (!workerSupported || workerFailed) return;

    let active = true;
    let controller = controllerRef.current;
    if (!controller) {
      try {
        controller = createWorkerController();
        controllerRef.current = controller;
      } catch {
        setWorkerFailed(true);
        return;
      }
    }

    void controller.analyze(prepared.input).then((output) => {
      if (!active || !output) return;
      if (output.symbol !== prepared.input.symbol || output.timeframe !== prepared.input.timeframe) {
        throw new Error("AUTO_TRENDLINE_WORKER_OUTPUT_IDENTITY_MISMATCH");
      }
      setPublished({
        requestKey: prepared.key,
        output,
      });
    }).catch(() => {
      if (!active) return;
      if (controllerRef.current === controller) {
        controller.dispose();
        controllerRef.current = null;
      }
      setWorkerFailed(true);
    });

    return () => {
      active = false;
      // Settle this generation immediately. Waiting for the next effect to
      // call analyze() would leave work pending during request transitions,
      // and there may be no next analysis during an unmount.
      if (controllerRef.current === controller) controller.cancel();
    };
  }, [prepared, workerFailed, workerSupported]);

  const output = synchronousFallbackOutput
    ?? (published?.requestKey === prepared.key ? published.output : pendingOutput);
  // Pivot/Ichimoku/Fib confluence is composed here, outside of the native
  // engine. That lets their updates reach consumers without changing the
  // Trendline snapshot or re-running the worker.
  return trendlineAnalysisFromOutput(request, output);
}
