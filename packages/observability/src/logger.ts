import { context, trace } from "@opentelemetry/api";
import { redactSensitiveAttributes, redactString } from "./redact.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createLogger(
  service: string,
  minLevel: LogLevel = "info"
): Logger {
  const emit = (
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>
  ): void => {
    if (LEVEL_RANK[level] < LEVEL_RANK[minLevel]) {
      return;
    }
    const activeSpan = trace.getSpan(context.active());
    const spanCtx = activeSpan?.spanContext();

    const record = {
      timestamp: new Date().toISOString(),
      level,
      service,
      message: redactString(message),
      traceId: spanCtx?.traceId,
      spanId: spanCtx?.spanId,
      ...(meta ? redactSensitiveAttributes(meta) : {}),
    };

    const line = JSON.stringify(record);
    if (level === "error") {
      console.error(line);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    debug: (m, meta) => emit("debug", m, meta),
    info: (m, meta) => emit("info", m, meta),
    warn: (m, meta) => emit("warn", m, meta),
    error: (m, meta) => emit("error", m, meta),
  };
}
