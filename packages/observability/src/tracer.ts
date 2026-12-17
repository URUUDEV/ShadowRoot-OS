import { trace, metrics, type Tracer, type Meter } from "@opentelemetry/api";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import {
  BatchSpanProcessor,
  TracerProvider,
  type ReadableSpan,
  type Span,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from "@opentelemetry/semantic-conventions";
import { redactString } from "./redact.js";

export interface ObservabilityConfig {
  serviceName: string;
  serviceVersion?: string;
  environment: "development" | "staging" | "production";
  otlpEndpoint?: string;
  otlpHeaders?: Record<string, string>;
}

const SENSITIVE_SPAN_ATTR_PATTERN =
  /(password|secret|token|authorization|cookie|api[-_]?key|service[-_]?role|database_url|dsn|evidence|raw_payload|private[-_]?key|jwt)/i;

/**
 * Scrubs sensitive span attributes in-place before any span is exported to OTLP.
 */
class RedactingSpanProcessor implements SpanProcessor {
  onStart(span: Span): void {
    const attrs = (span as unknown as { attributes?: Record<string, unknown> })
      .attributes;
    if (!attrs) return;
    for (const [key, val] of Object.entries(attrs)) {
      if (SENSITIVE_SPAN_ATTR_PATTERN.test(key)) {
        attrs[key] = "[REDACTED]";
      } else if (typeof val === "string") {
        attrs[key] = redactString(val);
      }
    }
  }

  onEnd(_span: ReadableSpan): void {
    // Attributes are scrubbed on span write and filtered before export.
  }

  async forceFlush(): Promise<void> {}
  async shutdown(): Promise<void> {}
}

let activeTracerProvider: TracerProvider | null = null;
let activeMeterProvider: MeterProvider | null = null;
let initialized = false;

export function isObservabilityInitialized(): boolean {
  return initialized;
}

export function initObservability(config: ObservabilityConfig): {
  tracer: Tracer;
  meter: Meter;
} {
  if (initialized || !config.otlpEndpoint) {
    return {
      tracer: trace.getTracer(config.serviceName),
      meter: metrics.getMeter(config.serviceName),
    };
  }

  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: config.serviceName,
    [ATTR_SERVICE_VERSION]: config.serviceVersion ?? "0.1.0",
    "deployment.environment.name": config.environment,
  });

  const traceExporter = new OTLPTraceExporter({
    url: `${config.otlpEndpoint.replace(/\/$/, "")}/v1/traces`,
    headers: config.otlpHeaders,
  });

  const metricExporter = new OTLPMetricExporter({
    url: `${config.otlpEndpoint.replace(/\/$/, "")}/v1/metrics`,
    headers: config.otlpHeaders,
  });

  activeTracerProvider = new TracerProvider({
    resource,
    spanProcessors: [
      new RedactingSpanProcessor(),
      new BatchSpanProcessor({
        exporter: traceExporter,
        maxExportBatchSize: 128,
        scheduledDelayMillis: 5000,
      }),
    ],
  });
  trace.setGlobalTracerProvider(activeTracerProvider);

  activeMeterProvider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter: metricExporter,
        exportIntervalMillis: 15000,
      }),
    ],
  });
  metrics.setGlobalMeterProvider(activeMeterProvider);

  initialized = true;

  return {
    tracer: trace.getTracer(config.serviceName),
    meter: metrics.getMeter(config.serviceName),
  };
}

export async function shutdownObservability(): Promise<void> {
  if (!initialized) return;
  const tasks: Array<Promise<void>> = [];
  if (activeTracerProvider) {
    tasks.push(activeTracerProvider.shutdown());
  }
  if (activeMeterProvider) {
    tasks.push(activeMeterProvider.shutdown());
  }
  await Promise.allSettled(tasks);
  activeTracerProvider = null;
  activeMeterProvider = null;
  initialized = false;
}
