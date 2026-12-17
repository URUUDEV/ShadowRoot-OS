-- Client billing; additive, local verification first; existing-environment migration awaits owner approval.
CREATE TABLE public.client_memberships (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
 "client_id" uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
 "user_id" uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "status" text NOT NULL DEFAULT 'ACTIVE',
 "granted_by" uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX client_memberships_scope_uq ON public.client_memberships (tenant_id,client_id,user_id);
--> statement-breakpoint
CREATE INDEX client_memberships_user_idx ON public.client_memberships (user_id);
--> statement-breakpoint
CREATE TABLE public.billing_accounts (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
 "client_id" uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
 "project_id" uuid NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
 "proposal_id" uuid NOT NULL REFERENCES public.enquiry_proposals(id) ON DELETE RESTRICT,
 "proposal_revision" integer NOT NULL,
 "reference" text NOT NULL,
 "snapshot" jsonb NOT NULL,
 "status" text NOT NULL DEFAULT 'AWAITING_ACCEPTANCE',
 "signed_agreement_reference" text,
 "agreement_verified_by" uuid REFERENCES public.users(id) ON DELETE RESTRICT,
 "agreement_verified_at" timestamptz,
 "notification_email" text,
 "recipient_user_id" uuid REFERENCES public.users(id) ON DELETE RESTRICT,
 "email_enabled" boolean NOT NULL DEFAULT false,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_accounts_proposal_uq ON public.billing_accounts (proposal_id,proposal_revision);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_accounts_reference_uq ON public.billing_accounts (reference);
--> statement-breakpoint
CREATE INDEX billing_accounts_client_idx ON public.billing_accounts (tenant_id,client_id);
--> statement-breakpoint
CREATE TABLE public.billing_agreements (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "snapshot" jsonb NOT NULL,
 "snapshot_hash" text NOT NULL,
 "accepted_by" uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "accepted_name" text NOT NULL,
 "accepted_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_agreements_account_uq ON public.billing_agreements (account_id);
--> statement-breakpoint
CREATE INDEX billing_agreements_scope_idx ON public.billing_agreements (tenant_id,client_id);
--> statement-breakpoint
CREATE TABLE public.billing_invoices (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "reference" text NOT NULL,
 "sequence" integer NOT NULL,
 "label" text NOT NULL,
 "amount_minor" integer NOT NULL,
 "due_at" timestamptz NOT NULL,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_invoices_reference_uq ON public.billing_invoices (reference);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_invoices_sequence_uq ON public.billing_invoices (account_id,sequence);
--> statement-breakpoint
CREATE INDEX billing_invoices_due_idx ON public.billing_invoices (tenant_id,due_at);
--> statement-breakpoint
CREATE TABLE public.billing_payment_reports (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "reported_by" uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "amount_minor" integer NOT NULL,
 "method" text NOT NULL,
 "transaction_reference" text NOT NULL,
 "reference_hash" text NOT NULL,
 "status" text NOT NULL DEFAULT 'PENDING',
 "review_note" text,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_reports_dedupe_uq ON public.billing_payment_reports (account_id,method,reference_hash);
--> statement-breakpoint
CREATE INDEX billing_reports_scope_idx ON public.billing_payment_reports (tenant_id,client_id);
--> statement-breakpoint
CREATE TABLE public.billing_payments (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "report_id" uuid NOT NULL REFERENCES public.billing_payment_reports(id) ON DELETE RESTRICT,
 "receipt_reference" text NOT NULL,
 "amount_minor" integer NOT NULL,
 "method" text NOT NULL,
 "transaction_reference" text NOT NULL,
 "reference_hash" text NOT NULL,
 "verified_by" uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "verified_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_payments_report_uq ON public.billing_payments (report_id);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_payments_receipt_uq ON public.billing_payments (receipt_reference);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_payments_transaction_uq ON public.billing_payments (tenant_id,method,reference_hash);
--> statement-breakpoint
CREATE INDEX billing_payments_scope_idx ON public.billing_payments (tenant_id,client_id);
--> statement-breakpoint
CREATE TABLE public.billing_allocations (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "payment_id" uuid NOT NULL REFERENCES public.billing_payments(id) ON DELETE RESTRICT,
 "invoice_id" uuid NOT NULL REFERENCES public.billing_invoices(id) ON DELETE RESTRICT,
 "amount_minor" integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_allocations_invoice_uq ON public.billing_allocations (payment_id,invoice_id);
--> statement-breakpoint
CREATE INDEX billing_allocations_invoice_idx ON public.billing_allocations (invoice_id);
--> statement-breakpoint
CREATE TABLE public.billing_events (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "event_type" text NOT NULL,
 "actor_id" uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX billing_events_scope_idx ON public.billing_events (tenant_id,client_id,created_at);
--> statement-breakpoint
CREATE TABLE public.billing_support (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "created_by" uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 "subject" text NOT NULL,
 "message" text NOT NULL,
 "reply" text,
 "status" text NOT NULL DEFAULT 'OPEN',
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX billing_support_scope_idx ON public.billing_support (tenant_id,client_id);
--> statement-breakpoint
CREATE TABLE public.billing_notifications (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "dedupe_key" text NOT NULL,
 "kind" text NOT NULL,
 "state" text NOT NULL DEFAULT 'PENDING',
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_notifications_dedupe_uq ON public.billing_notifications (tenant_id,dedupe_key);
--> statement-breakpoint
CREATE TABLE public.billing_mail_outbox (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "client_id" uuid NOT NULL,
 "account_id" uuid NOT NULL REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
 "dedupe_key" text NOT NULL,
 "recipient" text NOT NULL,
 "recipient_hash" text NOT NULL,
 "delivery_envelope" jsonb,
 "payload" jsonb NOT NULL,
 "state" text NOT NULL DEFAULT 'PENDING',
 "attempts" integer NOT NULL DEFAULT 0,
 "first_attempt_at" timestamptz,
 "next_attempt_at" timestamptz NOT NULL DEFAULT now(),
 "lease_until" timestamptz,
 "provider_id" text,
 "delivered_at" timestamptz,
 "suppressed" boolean NOT NULL DEFAULT false,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_mail_dedupe_uq ON public.billing_mail_outbox (tenant_id,dedupe_key);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_mail_provider_uq ON public.billing_mail_outbox (provider_id);
--> statement-breakpoint
CREATE INDEX billing_mail_dispatch_idx ON public.billing_mail_outbox (tenant_id,state,next_attempt_at);
--> statement-breakpoint
CREATE TABLE public.billing_mail_events (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "event_id" text NOT NULL,
 "provider_id" text NOT NULL,
 "kind" text NOT NULL,
 "processed_at" timestamptz,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_mail_events_id_uq ON public.billing_mail_events (tenant_id,event_id);
--> statement-breakpoint
CREATE TABLE public.billing_mail_suppressions (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "tenant_id" uuid NOT NULL,
 "recipient_hash" text NOT NULL,
 "reason" text NOT NULL,
 "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX billing_mail_suppression_uq ON public.billing_mail_suppressions (tenant_id,recipient_hash);
--> statement-breakpoint

CREATE UNIQUE INDEX clients_billing_scope_uq ON public.clients(id,tenant_id);
CREATE UNIQUE INDEX projects_billing_scope_uq ON public.projects(id,client_id,tenant_id);
ALTER TABLE public.client_memberships ADD CONSTRAINT client_membership_scope_fk FOREIGN KEY(client_id,tenant_id) REFERENCES public.clients(id,tenant_id);
ALTER TABLE public.billing_accounts ADD CONSTRAINT billing_client_scope_fk FOREIGN KEY(client_id,tenant_id) REFERENCES public.clients(id,tenant_id);
ALTER TABLE public.billing_accounts ADD CONSTRAINT billing_project_scope_fk FOREIGN KEY(project_id,client_id,tenant_id) REFERENCES public.projects(id,client_id,tenant_id);
ALTER TABLE public.billing_accounts ADD CONSTRAINT billing_proposal_scope_fk FOREIGN KEY(proposal_id,tenant_id) REFERENCES public.enquiry_proposals(id,tenant_id);
ALTER TABLE public.billing_accounts ADD CONSTRAINT billing_version_fk FOREIGN KEY(proposal_id,proposal_revision) REFERENCES public.proposal_versions(proposal_id,revision);
CREATE UNIQUE INDEX billing_account_scope_uq ON public.billing_accounts(id,tenant_id,client_id);
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['billing_agreements','billing_invoices','billing_payment_reports','billing_payments','billing_allocations','billing_events','billing_support','billing_notifications','billing_mail_outbox'] LOOP
  EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY(account_id,tenant_id,client_id) REFERENCES public.billing_accounts(id,tenant_id,client_id)',t,t||'_account_scope_fk');
 END LOOP;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX billing_invoice_allocation_scope_uq ON public.billing_invoices(id,account_id,tenant_id,client_id);
CREATE UNIQUE INDEX billing_payment_allocation_scope_uq ON public.billing_payments(id,account_id,tenant_id,client_id);
ALTER TABLE public.billing_allocations ADD CONSTRAINT allocation_invoice_scope_fk FOREIGN KEY(invoice_id,account_id,tenant_id,client_id) REFERENCES public.billing_invoices(id,account_id,tenant_id,client_id);
ALTER TABLE public.billing_allocations ADD CONSTRAINT allocation_payment_scope_fk FOREIGN KEY(payment_id,account_id,tenant_id,client_id) REFERENCES public.billing_payments(id,account_id,tenant_id,client_id);
ALTER TABLE public.billing_invoices ADD CHECK(amount_minor>0 AND amount_minor<=2000000 AND sequence BETWEEN 1 AND 12);
ALTER TABLE public.billing_payments ADD CHECK(amount_minor>0 AND amount_minor<=2000000);
ALTER TABLE public.billing_payment_reports ADD CHECK(amount_minor>0 AND amount_minor<=2000000 AND status IN ('PENDING','VERIFIED','REJECTED'));
ALTER TABLE public.billing_allocations ADD CHECK(amount_minor>0 AND amount_minor<=2000000);
ALTER TABLE public.billing_accounts ADD CHECK(status IN ('AWAITING_ACCEPTANCE','AWAITING_DEPOSIT','READY_TO_START','ACTIVE','COMPLETED','CANCELLED'));
--> statement-breakpoint
ALTER TABLE public.client_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_memberships FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON public.client_memberships TO shadowroot_app;
CREATE POLICY client_membership_self ON public.client_memberships FOR SELECT TO shadowroot_app USING(user_id=(SELECT app_auth.uid()));
CREATE POLICY client_membership_admin ON public.client_memberships FOR ALL TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())='authenticated' AND EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=client_memberships.tenant_id AND m.user_id=(SELECT app_auth.uid()) AND m.role IN ('owner','admin') AND m.status='ACTIVE')) WITH CHECK(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())='authenticated' AND EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=client_memberships.tenant_id AND m.user_id=(SELECT app_auth.uid()) AND m.role IN ('owner','admin') AND m.status='ACTIVE'));
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['billing_accounts','billing_agreements','billing_invoices','billing_payment_reports','billing_payments','billing_allocations','billing_events','billing_support','billing_notifications','billing_mail_outbox','billing_mail_events','billing_mail_suppressions'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO shadowroot_app',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())=''authenticated'' AND EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=(SELECT app_auth.tenant_id()) AND m.user_id=(SELECT app_auth.uid()) AND m.role IN (''owner'',''admin'') AND m.status=''ACTIVE'')) WITH CHECK(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())=''authenticated'' AND EXISTS(SELECT 1 FROM public.tenant_memberships m WHERE m.tenant_id=(SELECT app_auth.tenant_id()) AND m.user_id=(SELECT app_auth.uid()) AND m.role IN (''owner'',''admin'') AND m.status=''ACTIVE''))',t||'_admin',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['billing_accounts','billing_agreements','billing_invoices','billing_payment_reports','billing_payments','billing_allocations','billing_events','billing_support'] LOOP
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())=''client'' AND EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.tenant_id=%I.tenant_id AND m.client_id=%I.client_id AND m.user_id=(SELECT app_auth.uid()) AND m.status=''ACTIVE''))',t||'_client_read',t,t,t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['billing_agreements','billing_invoices','billing_payment_reports','billing_events','billing_support','billing_mail_outbox'] LOOP
  EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO shadowroot_app WITH CHECK(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())=''client'' AND EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.tenant_id=%I.tenant_id AND m.client_id=%I.client_id AND m.user_id=(SELECT app_auth.uid()) AND m.status=''ACTIVE''))',t||'_client_insert',t,t,t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['billing_mail_outbox','billing_mail_events','billing_mail_suppressions'] LOOP
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())=''mail_dispatch'') WITH CHECK(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())=''mail_dispatch'')',t||'_dispatch',t);
 END LOOP;
END $$;
--> statement-breakpoint
GRANT UPDATE ON public.billing_accounts,public.billing_payment_reports,public.billing_support,public.billing_notifications,public.billing_mail_outbox TO shadowroot_app;
CREATE POLICY billing_account_client_update ON public.billing_accounts FOR UPDATE TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())='client' AND EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.tenant_id=billing_accounts.tenant_id AND m.client_id=billing_accounts.client_id AND m.user_id=(SELECT app_auth.uid()) AND m.status='ACTIVE')) WITH CHECK(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())='client' AND EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.tenant_id=billing_accounts.tenant_id AND m.client_id=billing_accounts.client_id AND m.user_id=(SELECT app_auth.uid()) AND m.status='ACTIVE'));
--> statement-breakpoint
-- Portal identities have no tenant-wide operator access, even under a raw app-role query.
DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT LIKE 'billing_%' AND tablename NOT IN ('client_memberships','clients','projects','users','tenants') LOOP
  EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO shadowroot_app USING((SELECT app_auth.actor_role()) NOT IN (''client'',''mail_dispatch'')) WITH CHECK((SELECT app_auth.actor_role()) NOT IN (''client'',''mail_dispatch''))',t||'_portal_guard',t);
 END LOOP;
END $$;
CREATE POLICY users_portal_guard ON public.users AS RESTRICTIVE FOR ALL TO shadowroot_app USING((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch') OR id=(SELECT app_auth.uid())) WITH CHECK((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch') OR id=(SELECT app_auth.uid()));
CREATE POLICY clients_portal_guard ON public.clients AS RESTRICTIVE FOR ALL TO shadowroot_app USING((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch') OR EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.client_id=clients.id AND m.tenant_id=clients.tenant_id AND m.user_id=(SELECT app_auth.uid()) AND m.status='ACTIVE')) WITH CHECK((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch'));
CREATE POLICY projects_portal_guard ON public.projects AS RESTRICTIVE FOR ALL TO shadowroot_app USING((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch') OR EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.client_id=projects.client_id AND m.tenant_id=projects.tenant_id AND m.user_id=(SELECT app_auth.uid()) AND m.status='ACTIVE')) WITH CHECK((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch'));
CREATE POLICY tenants_portal_guard ON public.tenants AS RESTRICTIVE FOR ALL TO shadowroot_app USING((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch') OR EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.tenant_id=tenants.id AND m.user_id=(SELECT app_auth.uid()) AND m.status='ACTIVE')) WITH CHECK((SELECT app_auth.actor_role()) NOT IN ('client','mail_dispatch'));
--> statement-breakpoint
CREATE FUNCTION app_auth.guard_billing_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF ROW(NEW.tenant_id,NEW.client_id,NEW.project_id,NEW.proposal_id,NEW.proposal_revision,NEW.reference,NEW.snapshot) IS DISTINCT FROM ROW(OLD.tenant_id,OLD.client_id,OLD.project_id,OLD.proposal_id,OLD.proposal_revision,OLD.reference,OLD.snapshot) THEN RAISE EXCEPTION 'Billing quotation snapshot is immutable'; END IF;
 IF app_auth.actor_role()='client' THEN
  IF ROW(NEW.signed_agreement_reference,NEW.agreement_verified_by,NEW.agreement_verified_at) IS DISTINCT FROM ROW(OLD.signed_agreement_reference,OLD.agreement_verified_by,OLD.agreement_verified_at) THEN RAISE EXCEPTION 'Administrator verification is required'; END IF;
  IF NEW.status<>OLD.status AND NOT(OLD.status='AWAITING_ACCEPTANCE' AND NEW.status='AWAITING_DEPOSIT' AND EXISTS(SELECT 1 FROM public.billing_agreements a WHERE a.account_id=NEW.id AND a.accepted_by=app_auth.uid())) THEN RAISE EXCEPTION 'Invalid client billing transition'; END IF;
  IF ROW(NEW.notification_email,NEW.recipient_user_id) IS DISTINCT FROM ROW(OLD.notification_email,OLD.recipient_user_id) AND NOT(OLD.status='AWAITING_ACCEPTANCE' AND NEW.status IN ('AWAITING_ACCEPTANCE','AWAITING_DEPOSIT') AND NEW.recipient_user_id=app_auth.uid() AND (OLD.recipient_user_id IS NULL OR OLD.recipient_user_id=app_auth.uid() OR NEW.status='AWAITING_DEPOSIT')) THEN RAISE EXCEPTION 'Recipient is frozen at acceptance'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_auth.guard_billing_snapshot() FROM PUBLIC;
CREATE TRIGGER billing_snapshot_immutable BEFORE UPDATE ON public.billing_accounts FOR EACH ROW EXECUTE FUNCTION app_auth.guard_billing_snapshot();
--> statement-breakpoint
CREATE FUNCTION app_auth.guard_billing_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ DECLARE s jsonb; BEGIN
 SELECT snapshot INTO s FROM public.billing_accounts WHERE id=NEW.account_id AND tenant_id=NEW.tenant_id AND client_id=NEW.client_id;
 IF s IS NULL OR NEW.amount_minor IS DISTINCT FROM (s->'instalments'->(NEW.sequence-1)->>'amountMinor')::integer OR NEW.due_at IS DISTINCT FROM (s->'instalments'->(NEW.sequence-1)->>'dueAt')::timestamptz THEN RAISE EXCEPTION 'Invoice must match the approved schedule'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_auth.guard_billing_invoice() FROM PUBLIC;
CREATE TRIGGER billing_invoice_matches_quote BEFORE INSERT ON public.billing_invoices FOR EACH ROW EXECUTE FUNCTION app_auth.guard_billing_invoice();
--> statement-breakpoint
-- Privacy enforcement only: these trigger functions are not executable APIs.
CREATE FUNCTION app_auth.stop_billing_mail() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF NOT NEW.email_enabled OR NEW.status='CANCELLED' OR NEW.notification_email IS DISTINCT FROM OLD.notification_email THEN UPDATE public.billing_mail_outbox SET suppressed=true,state='SUPPRESSED' WHERE account_id=NEW.id AND state IN ('PENDING','SENDING'); END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_auth.stop_billing_mail() FROM PUBLIC;
CREATE TRIGGER billing_mail_optout AFTER UPDATE ON public.billing_accounts FOR EACH ROW EXECUTE FUNCTION app_auth.stop_billing_mail();
CREATE FUNCTION app_auth.revoke_client_mail() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF NEW.status='REVOKED' THEN UPDATE public.billing_accounts SET email_enabled=false WHERE tenant_id=NEW.tenant_id AND client_id=NEW.client_id AND recipient_user_id=NEW.user_id; END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_auth.revoke_client_mail() FROM PUBLIC;
CREATE TRIGGER billing_mail_revoked AFTER UPDATE ON public.client_memberships FOR EACH ROW EXECUTE FUNCTION app_auth.revoke_client_mail();

--> statement-breakpoint
CREATE FUNCTION app_auth.guard_billing_acceptance() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ DECLARE a public.billing_accounts; BEGIN SELECT * INTO a FROM public.billing_accounts WHERE id=NEW.account_id; IF app_auth.actor_role()<>'client' OR NEW.accepted_by<>app_auth.uid() OR a.status<>'AWAITING_ACCEPTANCE' OR NEW.snapshot IS DISTINCT FROM a.snapshot THEN RAISE EXCEPTION 'Acceptance must preserve the client quotation'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION app_auth.guard_billing_acceptance() FROM PUBLIC;
CREATE TRIGGER billing_acceptance_snapshot BEFORE INSERT ON public.billing_agreements FOR EACH ROW EXECUTE FUNCTION app_auth.guard_billing_acceptance();

--> statement-breakpoint
CREATE POLICY billing_mail_client_read ON public.billing_mail_outbox FOR SELECT TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())='client' AND EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.tenant_id=billing_mail_outbox.tenant_id AND m.client_id=billing_mail_outbox.client_id AND m.user_id=(SELECT app_auth.uid()) AND m.status='ACTIVE'));
CREATE POLICY billing_mail_client_stop ON public.billing_mail_outbox FOR UPDATE TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())='client' AND EXISTS(SELECT 1 FROM public.client_memberships m WHERE m.tenant_id=billing_mail_outbox.tenant_id AND m.client_id=billing_mail_outbox.client_id AND m.user_id=(SELECT app_auth.uid()) AND m.status='ACTIVE')) WITH CHECK(state='SUPPRESSED' AND suppressed=true AND tenant_id=(SELECT app_auth.tenant_id()));
CREATE FUNCTION app_auth.guard_client_mail_stop() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN IF app_auth.actor_role()='client' AND (to_jsonb(NEW)-'state'-'suppressed') IS DISTINCT FROM (to_jsonb(OLD)-'state'-'suppressed') THEN RAISE EXCEPTION 'Client can only suppress billing mail'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION app_auth.guard_client_mail_stop() FROM PUBLIC;
CREATE TRIGGER billing_client_mail_stop BEFORE UPDATE ON public.billing_mail_outbox FOR EACH ROW EXECUTE FUNCTION app_auth.guard_client_mail_stop();

--> statement-breakpoint
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['billing_accounts','billing_invoices','billing_allocations','billing_notifications'] LOOP EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO shadowroot_app USING(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())=''mail_dispatch'')',t||'_mail_read',t);END LOOP;END $$;
CREATE POLICY billing_notifications_machine_insert ON public.billing_notifications FOR INSERT TO shadowroot_app WITH CHECK(tenant_id=(SELECT app_auth.tenant_id()) AND (SELECT app_auth.actor_role())='mail_dispatch');

--> statement-breakpoint
ALTER TABLE public.projects ADD COLUMN billing_controlled boolean NOT NULL DEFAULT false;
CREATE FUNCTION app_auth.guard_billing_project_state() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN IF OLD.billing_controlled AND NOT NEW.billing_controlled THEN RAISE EXCEPTION 'Billing control cannot be removed'; END IF; IF NEW.billing_controlled AND NEW.status IN ('ACTIVE','COMPLETED') AND NEW.status IS DISTINCT FROM OLD.status AND NOT EXISTS(SELECT 1 FROM public.billing_accounts a WHERE a.project_id=NEW.id AND a.tenant_id=NEW.tenant_id AND a.status=NEW.status) THEN RAISE EXCEPTION 'Use the verified billing workflow for project state changes'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION app_auth.guard_billing_project_state() FROM PUBLIC;
CREATE TRIGGER billing_project_state_guard BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION app_auth.guard_billing_project_state();

--> statement-breakpoint
CREATE FUNCTION app_auth.guard_billing_client_insert() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN IF app_auth.actor_role()='client' THEN IF TG_TABLE_NAME='billing_payment_reports' THEN IF NEW.reported_by<>app_auth.uid() OR NEW.status<>'PENDING' THEN RAISE EXCEPTION 'Client payment reports are unverified'; END IF; ELSIF TG_TABLE_NAME='billing_support' THEN IF NEW.created_by<>app_auth.uid() THEN RAISE EXCEPTION 'Invalid support author'; END IF; ELSIF TG_TABLE_NAME='billing_events' THEN IF NEW.actor_id<>app_auth.uid() THEN RAISE EXCEPTION 'Invalid event author'; END IF; END IF; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION app_auth.guard_billing_client_insert() FROM PUBLIC;
CREATE TRIGGER billing_report_client_insert BEFORE INSERT ON public.billing_payment_reports FOR EACH ROW EXECUTE FUNCTION app_auth.guard_billing_client_insert();
CREATE TRIGGER billing_support_client_insert BEFORE INSERT ON public.billing_support FOR EACH ROW EXECUTE FUNCTION app_auth.guard_billing_client_insert();
CREATE TRIGGER billing_event_client_insert BEFORE INSERT ON public.billing_events FOR EACH ROW EXECUTE FUNCTION app_auth.guard_billing_client_insert();

--> statement-breakpoint
GRANT UPDATE ON public.billing_mail_events TO shadowroot_app;
CREATE FUNCTION app_auth.guard_mail_event_origin() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN IF (to_jsonb(NEW)-'processed_at') IS DISTINCT FROM (to_jsonb(OLD)-'processed_at') THEN RAISE EXCEPTION 'Delivery event origin is immutable'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION app_auth.guard_mail_event_origin() FROM PUBLIC;
CREATE TRIGGER billing_mail_event_origin BEFORE UPDATE ON public.billing_mail_events FOR EACH ROW EXECUTE FUNCTION app_auth.guard_mail_event_origin();
