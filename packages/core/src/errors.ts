export class DomainError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super(message, 400, "VALIDATION_ERROR");
  }
}

export class ForbiddenError extends DomainError {
  constructor(message: string) {
    super(message, 403, "FORBIDDEN");
  }
}

export class MfaRequiredError extends DomainError {
  constructor(
    message = "Multi-factor authentication (AAL2) is required for this privileged action."
  ) {
    super(message, 403, "MFA_REQUIRED");
  }
}

export class SelfEscalationForbiddenError extends DomainError {
  constructor(
    message = "Agents are strictly forbidden from assigning or escalating permissions."
  ) {
    super(message, 403, "SELF_ESCALATION_FORBIDDEN");
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string) {
    super(message, 404, "NOT_FOUND");
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super(message, 409, "CONFLICT");
  }
}

export class RateLimitExceededError extends DomainError {
  readonly resetAtMs: number;

  constructor(resetAtMs: number) {
    super("Rate limit exceeded. Retry later.", 429, "RATE_LIMIT_EXCEEDED");
    this.resetAtMs = resetAtMs;
  }
}
