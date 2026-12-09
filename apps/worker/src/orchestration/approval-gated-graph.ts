import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type {
  DataClassification,
  ModelGateway,
  TenantAiPrivacyPolicy,
} from "@shadowroot/ai-gateway";

export const ALLOWLISTED_AGENT_ACTIONS = [
  "SUMMARIZE_EVIDENCE_METADATA",
  "CLASSIFY_SECURITY_FINDING",
  "GENERATE_REMEDIATION_PLAN",
  "ROTATE_COMPROMISED_CREDENTIALS",
  "MODIFY_NETWORK_POLICY",
] as const;

export type AllowlistedAgentAction = (typeof ALLOWLISTED_AGENT_ACTIONS)[number];

export const CRITICAL_ACTIONS: ReadonlySet<AllowlistedAgentAction> = new Set([
  "GENERATE_REMEDIATION_PLAN",
  "ROTATE_COMPROMISED_CREDENTIALS",
  "MODIFY_NETWORK_POLICY",
]);

export class DisallowedAgentActionError extends Error {
  constructor(action: string) {
    super(
      `Security block: arbitrary or unallowlisted agent action "${action}" is prohibited.`
    );
    this.name = "DisallowedAgentActionError";
  }
}

export type WorkflowExecutionStatus =
  | "INITIALIZED"
  | "AWAITING_HUMAN_APPROVAL"
  | "EXECUTED"
  | "REJECTED";

export const AgentWorkflowAnnotation = Annotation.Root({
  tenantId: Annotation<string>(),
  correlationId: Annotation<string>(),
  requestedAction: Annotation<string>(),
  dataClassification: Annotation<DataClassification>(),
  inputRef: Annotation<string>(),
  privacyPolicy: Annotation<TenantAiPrivacyPolicy>(),
  approvalStatus: Annotation<"NONE" | "PENDING" | "APPROVED" | "REJECTED">(),
  approvedByUserId: Annotation<string | undefined>(),
  requiresHumanApproval: Annotation<boolean>(),
  status: Annotation<WorkflowExecutionStatus>(),
  resultSummary: Annotation<string | undefined>(),
});

export type AgentWorkflowState = typeof AgentWorkflowAnnotation.State;

function isAllowlistedAction(value: string): value is AllowlistedAgentAction {
  return (ALLOWLISTED_AGENT_ACTIONS as ReadonlyArray<string>).includes(value);
}

/**
 * Builds the Sprint 1 LangGraph state machine enforcing:
 * 1. Strict action allowlisting (no arbitrary tool/shell execution).
 * 2. Mandatory human approval gate before critical actions execute.
 * 3. Provider-independent routing through CentralModelGateway.
 */
export function buildApprovalGatedAgentGraph(modelGateway: ModelGateway) {
  const validateInputAndAction = async (
    state: AgentWorkflowState
  ): Promise<Partial<AgentWorkflowState>> => {
    if (!isAllowlistedAction(state.requestedAction)) {
      throw new DisallowedAgentActionError(state.requestedAction);
    }

    const requiresHumanApproval = CRITICAL_ACTIONS.has(state.requestedAction);
    return {
      requiresHumanApproval,
      status: "INITIALIZED",
    };
  };

  const awaitHumanApproval = async (
    _state: AgentWorkflowState
  ): Promise<Partial<AgentWorkflowState>> => {
    return {
      status: "AWAITING_HUMAN_APPROVAL",
      resultSummary:
        "Critical action halted pending explicit human approval in approval_requests.",
    };
  };

  const rejectAction = async (
    _state: AgentWorkflowState
  ): Promise<Partial<AgentWorkflowState>> => {
    return {
      status: "REJECTED",
      resultSummary: "Critical action was rejected by human reviewer.",
    };
  };

  const executeApprovedAction = async (
    state: AgentWorkflowState
  ): Promise<Partial<AgentWorkflowState>> => {
    const response = await modelGateway.generate({
      correlationId: state.correlationId,
      capability: "reasoning",
      declaredClassification: state.dataClassification,
      privacyPolicy: state.privacyPolicy,
      messages: [
        {
          role: "system",
          content:
            "You are Shadowroot OS worker orchestration. Process only allowlisted metadata references.",
        },
        {
          role: "user",
          content: `Action=${state.requestedAction}; InputRef=${state.inputRef}`,
        },
      ],
    });

    return {
      status: "EXECUTED",
      resultSummary: `${response.providerId}:${response.modelId} -> ${response.content}`,
    };
  };

  const routeAfterValidation = (
    state: AgentWorkflowState
  ): "await_human_approval" | "reject_action" | "execute_approved_action" => {
    if (!state.requiresHumanApproval) {
      return "execute_approved_action";
    }
    if (state.approvalStatus === "REJECTED") {
      return "reject_action";
    }
    if (state.approvalStatus === "APPROVED" && Boolean(state.approvedByUserId)) {
      return "execute_approved_action";
    }
    return "await_human_approval";
  };

  return new StateGraph(AgentWorkflowAnnotation)
    .addNode("validate_input_and_action", validateInputAndAction)
    .addNode("await_human_approval", awaitHumanApproval)
    .addNode("reject_action", rejectAction)
    .addNode("execute_approved_action", executeApprovedAction)
    .addEdge(START, "validate_input_and_action")
    .addConditionalEdges("validate_input_and_action", routeAfterValidation, {
      await_human_approval: "await_human_approval",
      reject_action: "reject_action",
      execute_approved_action: "execute_approved_action",
    })
    .addEdge("await_human_approval", END)
    .addEdge("reject_action", END)
    .addEdge("execute_approved_action", END)
    .compile();
}
