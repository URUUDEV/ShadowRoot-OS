export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initObservability } = await import("@shadowroot/observability");
    const appEnv =
      process.env.APP_ENV === "production" || process.env.APP_ENV === "staging"
        ? process.env.APP_ENV
        : "development";

    initObservability({
      serviceName: process.env.OTEL_SERVICE_NAME ?? "shadowroot-web",
      environment: appEnv,
      otlpEndpoint:
        process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://127.0.0.1:4318",
    });
  }
}
