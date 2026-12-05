import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ApiError } from "../api";
import { currentTenant } from "../auth/me";
import { Permissions, can } from "../auth/permissions";
import { useMe } from "../auth/useMe";
import TextField from "../forms/TextField";
import { checkName } from "../forms/nameRules";
import { useForm, type FormErrors } from "../forms/useForm";
import { ErrorReference } from "../layout/ErrorReference";
import { usePageTitle } from "../layout/usePageTitle";
import {
  currentTenantNameOf,
  saveTenantName,
  tenantNameErrorOf,
  tenantNameQueryKey,
} from "../settings/settings";
import { useTenantName } from "../settings/useTenantName";
import NoAccess from "./NoAccess";

// The current tenant's settings (tenant.manage). The page is a list of sections, and each
// section is a component of its own: it loads its own data, has its own form and its own Save,
// and fails on its own, so one setting's error never hides the others.
//
// Adding a setting in a fork: copy TenantNameSection and give it its own fetch and save in
// settings/settings.ts, and its own GET and PUT in src/Api/Settings/SettingsController.cs (the
// comment there has the rest). Then list it below. A section that needs another permission
// checks it here, around its line, as well as on its endpoints.
export default function Settings() {
  usePageTitle("Settings");
  const { data: me } = useMe();
  const allowed = can(me, Permissions.tenantManage);

  if (!allowed) {
    return <NoAccess />;
  }

  const tenant = me ? currentTenant(me) : null;

  return (
    <>
      <h1>Settings</h1>
      <p className="lead">
        For {tenant?.name ?? "this tenant"}, and everyone in it.
      </p>

      <TenantNameSection tenantId={me?.currentTenantId ?? null} />
    </>
  );
}

// A type, not an interface, so it fits useForm's Record<string, string>.
type NameFields = { name: string };

function checkFields(fields: NameFields): FormErrors<NameFields> {
  const { error } = checkName(fields.name);
  return error ? { name: error } : {};
}

// The tenant's name: what every member sees in the tenant switcher and the header.
function TenantNameSection({ tenantId }: { tenantId: number | null }) {
  const tenantName = useTenantName(tenantId, true);

  return (
    <section className="page-section" aria-labelledby="settings-name-heading">
      <h2 id="settings-name-heading">Name</h2>
      {tenantName.error ? (
        tenantName.error instanceof ApiError &&
        tenantName.error.status === 403 ? (
          <p className="page-section-note">
            Your role here no longer includes changing settings.
          </p>
        ) : (
          <div role="alert">
            <p className="page-section-note">The server didn&apos;t answer.</p>
            <ErrorReference error={tenantName.error} />
            <button type="button" onClick={() => void tenantName.refetch()}>
              Try again
            </button>
          </div>
        )
      ) : tenantName.data ? (
        // Keyed by the tenant, so switching tenants starts the form again.
        <TenantNameForm
          key={tenantId}
          tenantId={tenantId}
          loadedName={tenantName.data.name}
        />
      ) : (
        <p className="page-section-note" role="status">
          Loading...
        </p>
      )}
    </section>
  );
}

function TenantNameForm({
  tenantId,
  loadedName,
}: {
  tenantId: number | null;
  loadedName: string;
}) {
  const queryClient = useQueryClient();
  const form = useForm({
    initial: { name: loadedName },
    // Every id in a section starts with its own prefix: the field's is `${idPrefix}-${field}`,
    // so a copied section needs a new one, or its label points at the wrong element.
    idPrefix: "tenant",
    check: checkFields,
  });
  // The name as last loaded or saved: sent with a save, so the API can tell whether someone
  // changed it in the meantime (409).
  const [loaded, setLoaded] = useState(loadedName);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setError(null);
    if (!form.validate()) {
      return;
    }

    setPending(true);
    try {
      const saved = await saveTenantName(form.values.name, loaded);
      setLoaded(saved.name);
      form.setValues({ name: saved.name });
      setNotice(saved.name === loaded ? "Nothing to save." : "Name saved.");
      // The name shows up in the tenant switcher (/me), this page's lead, the dashboard and
      // the other pages' leads. Each reads it fresh, so refetching everything shows it
      // everywhere without a reload. A rename is rare.
      queryClient.setQueryData(tenantNameQueryKey(tenantId), saved);
      void queryClient.invalidateQueries();
    } catch (caught) {
      handleFailure(caught);
    } finally {
      setPending(false);
    }
  }

  function handleFailure(caught: unknown) {
    const fieldError = tenantNameErrorOf(caught);
    if (fieldError) {
      form.showErrors({ name: fieldError });
      return;
    }

    // Another admin renamed the tenant since this page loaded. No merge screen for one field:
    // show their name, keep what was typed, and the next save applies it over theirs.
    const current = currentTenantNameOf(caught);
    if (current) {
      setLoaded(current.name);
      setError(
        `Someone else renamed this tenant to "${current.name}" since you opened this page. Save again to use the name in the field.`,
      );
      return;
    }

    setError(
      caught instanceof ApiError && caught.detail
        ? caught.detail
        : "The server didn't answer. Try again in a moment.",
    );
  }

  return (
    <>
      <div role="status">{notice && <p className="notice">{notice}</p>}</div>
      <form
        method="post"
        onSubmit={submit}
        className="narrow-form"
        aria-describedby={error ? "tenant-form-error" : undefined}
        noValidate
      >
        <TextField
          label="Tenant name"
          hint="Everyone in this tenant sees it: in the tenant switcher, and at the top of most pages."
          autoComplete="organization"
          {...form.field("name")}
        />

        <div id="tenant-form-error" role="alert" className="form-error">
          {error}
        </div>

        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Saving..." : "Save name"}
        </button>
      </form>
    </>
  );
}
