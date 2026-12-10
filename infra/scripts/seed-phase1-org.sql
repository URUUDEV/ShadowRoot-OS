-- Phase 1 Canonical Organization & Inactive Agent Registry Seed
-- Safe & idempotent: resolves the ACTIVE 'shadowroot-internal' tenant and an
-- active owner user row from public.tenant_memberships JOIN public.users,
-- upserts all 6 core departments, and registers the 6 canonical AI workforce
-- identities with is_runtime_enabled = false (Sprint 1 registry-only mode).

DO $$
DECLARE
  v_tenant_id uuid;
  v_owner_id uuid;
  v_dept_id uuid;
  v_agent_uuid uuid;
BEGIN
  SELECT id INTO v_tenant_id
  FROM public.tenants
  WHERE slug = 'shadowroot-internal' AND status = 'ACTIVE'
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Active tenant shadowroot-internal not found.';
  END IF;

  SELECT u.id INTO v_owner_id
  FROM public.tenant_memberships AS tm
  INNER JOIN public.users AS u
    ON u.id = tm.user_id
  WHERE tm.tenant_id = v_tenant_id
    AND tm.status = 'ACTIVE'
    AND tm.role IN ('owner', 'admin')
  ORDER BY CASE WHEN tm.role = 'owner' THEN 0 ELSE 1 END, tm.created_at ASC
  LIMIT 1;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'No active owner/admin user found in public.users + public.tenant_memberships for shadowroot-internal.';
  END IF;

  -- 1. Seed all 6 approved Shadowroot departments
  INSERT INTO public.departments (tenant_id, code, name, description, lead_user_id, status)
  VALUES
    (v_tenant_id, 'EXEC-CMD', 'Executive Command Centre', 'Strategic decisions, cross-company operational oversight, and escalation governance.', v_owner_id, 'ACTIVE'),
    (v_tenant_id, 'ENG-CORE', 'Software Engineering', 'Platform architecture, reliability engineering, testing, and delivery pipelines.', v_owner_id, 'ACTIVE'),
    (v_tenant_id, 'SEC-OPS', 'Cybersecurity Operations', 'Defensive monitoring, vulnerability triage, and incident coordination.', v_owner_id, 'ACTIVE'),
    (v_tenant_id, 'FIN-ADMIN', 'Finance & Administration', 'Financial oversight, budgeting, compliance records, and vendor governance.', v_owner_id, 'ACTIVE'),
    (v_tenant_id, 'RES-INTEL', 'Research & Intelligence', 'Threat research, knowledge synthesis, and technical intelligence discovery.', v_owner_id, 'ACTIVE'),
    (v_tenant_id, 'BD-INTAKE', 'Business Development & Intake', 'Client enquiries, project scoping, and Academy onboarding.', v_owner_id, 'ACTIVE')
  ON CONFLICT (tenant_id, code) DO NOTHING;

  -- 2. Register the 6 canonical inactive AI workforce agents + initial 0.1.0 versions
  FOR v_agent_uuid, v_dept_id IN
    WITH specs(agent_id, name, dept_code, role, autonomy_level, config) AS (
      VALUES
        ('AGT-ATLAS-01', 'Atlas', 'ENG-CORE', 'Principal Software Engineering Specialist', 'L2', '{"archetype":"atlas","domain":"engineering","sprint1Mode":"registry-only"}'::jsonb),
        ('AGT-SENTINEL-01', 'Sentinel', 'SEC-OPS', 'Defensive Cybersecurity Operations Specialist', 'L2', '{"archetype":"sentinel","domain":"cybersecurity","sprint1Mode":"registry-only"}'::jsonb),
        ('AGT-ORACLE-01', 'Oracle', 'RES-INTEL', 'Threat Research & Intelligence Analyst', 'L1', '{"archetype":"oracle","domain":"intelligence","sprint1Mode":"registry-only"}'::jsonb),
        ('AGT-NEXUS-01', 'Nexus', 'EXEC-CMD', 'Executive Command & Cross-Department Coordinator', 'L2', '{"archetype":"nexus","domain":"executive","sprint1Mode":"registry-only"}'::jsonb),
        ('AGT-LEDGER-01', 'Ledger', 'FIN-ADMIN', 'Finance, Procurement & Governance Analyst', 'L1', '{"archetype":"ledger","domain":"finance","sprint1Mode":"registry-only"}'::jsonb),
        ('AGT-VECTOR-01', 'Vector', 'BD-INTAKE', 'Client Intake & Operations Triage Specialist', 'L2', '{"archetype":"vector","domain":"operations","sprint1Mode":"registry-only"}'::jsonb)
    ),
    ins_agents AS (
      INSERT INTO public.agents (
        tenant_id,
        agent_id,
        name,
        department_id,
        role,
        current_version,
        supervisor_user_id,
        configuration,
        status,
        autonomy_level,
        approval_policy,
        is_runtime_enabled,
        created_by_user_id
      )
      SELECT
        v_tenant_id,
        s.agent_id,
        s.name,
        d.id,
        s.role,
        '0.1.0',
        v_owner_id,
        s.config,
        'REGISTERED',
        s.autonomy_level,
        '{"requireHumanApprovalForL4":true}'::jsonb,
        false,
        v_owner_id
      FROM specs AS s
      INNER JOIN public.departments AS d
        ON d.tenant_id = v_tenant_id AND d.code = s.dept_code
      ON CONFLICT (tenant_id, agent_id) DO NOTHING
      RETURNING id, department_id
    )
    SELECT id, department_id FROM ins_agents
  LOOP
    INSERT INTO public.agent_versions (
      tenant_id,
      agent_uuid,
      version,
      changelog,
      configuration_snapshot,
      autonomy_level_snapshot,
      approval_policy_snapshot,
      created_by_user_id
    )
    SELECT
      a.tenant_id,
      a.id,
      a.current_version,
      'Phase 1 canonical inactive registry seed',
      a.configuration,
      a.autonomy_level,
      a.approval_policy,
      v_owner_id
    FROM public.agents AS a
    WHERE a.id = v_agent_uuid
    ON CONFLICT (agent_uuid, version) DO NOTHING;
  END LOOP;
END
$$;

-- Verification summary
SELECT 'department' AS entity_type, d.code AS key, d.name AS label, d.status AS state
FROM public.departments AS d
INNER JOIN public.tenants AS t ON t.id = d.tenant_id
WHERE t.slug = 'shadowroot-internal'
UNION ALL
SELECT 'agent' AS entity_type, a.agent_id AS key, a.name || ' (' || a.autonomy_level || ', runtime=' || a.is_runtime_enabled::text || ')' AS label, a.status AS state
FROM public.agents AS a
INNER JOIN public.tenants AS t ON t.id = a.tenant_id
WHERE t.slug = 'shadowroot-internal'
ORDER BY entity_type DESC, key ASC;
