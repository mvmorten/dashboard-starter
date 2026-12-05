import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ApiError } from "../api";
import TextField from "../forms/TextField";
import { checkName } from "../forms/nameRules";
import { useForm, type FormErrors } from "../forms/useForm";
import { ErrorReference } from "../layout/ErrorReference";
import { usePageTitle } from "../layout/usePageTitle";
import {
  currentProfileOf,
  displayNameErrorOf,
  profileQueryKey,
  saveDisplayName,
  type Profile as ProfileData,
} from "../profile/profile";
import { useProfile } from "../profile/useProfile";

// A type, not an interface, so it fits useForm's Record<string, string>.
type NameFields = { displayName: string };

function check(fields: NameFields): FormErrors<NameFields> {
  const { error } = checkName(fields.displayName);
  return error ? { displayName: error } : {};
}

// Your own account: your name (which you can change), your email (which you can't, here), and
// the tenants you belong to with your role in each. The same in every tenant.
export default function Profile() {
  usePageTitle("Profile");
  const profile = useProfile();

  if (profile.error) {
    return (
      <div role="alert">
        <h1>Profile</h1>
        <p className="lead">The server didn&apos;t answer.</p>
        <ErrorReference error={profile.error} />
        <button type="button" onClick={() => void profile.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  if (!profile.data) {
    return (
      <>
        <h1>Profile</h1>
        <p className="lead" role="status">
          Loading...
        </p>
      </>
    );
  }

  const { email, isDemo, tenants } = profile.data;

  return (
    <>
      <h1>Profile</h1>
      <p className="lead">
        Your account. It&apos;s the same in every tenant you belong to.
      </p>

      <NameSection profile={profile.data} />

      <section className="page-section" aria-labelledby="profile-email">
        <h2 id="profile-email">Email</h2>
        <p className="read-only-value">{email}</p>
        <p className="page-section-note">
          It can&apos;t be changed here: a new address has to be confirmed by an
          email sent to it, and that step isn&apos;t built yet.
        </p>
      </section>

      <section className="page-section" aria-labelledby="profile-tenants">
        <h2 id="profile-tenants">Your tenants</h2>
        {tenants.length === 0 ? (
          <p className="page-section-note">
            You don&apos;t belong to any tenant yet.
          </p>
        ) : (
          <ul className="tenant-roles">
            {tenants.map((tenant) => (
              <li key={tenant.id}>
                <span className="tenant-roles-name">{tenant.name}</span>
                <span className="tenant-roles-role">{tenant.role}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!isDemo && (
        <section className="page-section" aria-labelledby="profile-password">
          <h2 id="profile-password">Password</h2>
          <Link to="/change-password" className="section-link">
            Change password
          </Link>
        </section>
      )}
    </>
  );
}

// The one editable field. Its own component, so the form starts from the loaded name.
function NameSection({ profile }: { profile: ProfileData }) {
  const queryClient = useQueryClient();
  const form = useForm({
    initial: { displayName: profile.displayName },
    idPrefix: "profile",
    check,
  });
  // The name as last loaded or saved: sent with a save, so the API can tell whether someone
  // changed it in the meantime (409).
  const [loaded, setLoaded] = useState(profile.displayName);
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
      const saved = await saveDisplayName(form.values.displayName, loaded);
      setLoaded(saved.displayName);
      form.setValues({ displayName: saved.displayName });
      setNotice(
        saved.displayName === loaded ? "Nothing to save." : "Name saved.",
      );
      queryClient.setQueryData(profileQueryKey, saved);
      // The name shows up all over: the user menu (/me), the Members page, the audit log, a
      // customer's "updated by". Every one of them reads it fresh from Users, so refetching
      // everything is the simple way to show it everywhere without a reload. A rename is rare.
      void queryClient.invalidateQueries();
    } catch (caught) {
      handleFailure(caught);
    } finally {
      setPending(false);
    }
  }

  function handleFailure(caught: unknown) {
    const fieldError = displayNameErrorOf(caught);
    if (fieldError) {
      form.showErrors({ displayName: fieldError });
      return;
    }

    // Someone changed it since this page loaded (another tab). Keep what was typed; the next
    // save applies it over the name shown here.
    const current = currentProfileOf(caught);
    if (current) {
      setLoaded(current.displayName);
      queryClient.setQueryData(profileQueryKey, current);
      setError(
        `Your name was changed to "${current.displayName}" since you opened this page, maybe in another tab. Save again to use the name in the field.`,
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
    <section className="page-section" aria-labelledby="profile-name">
      <h2 id="profile-name">Your name</h2>
      <div role="status">{notice && <p className="notice">{notice}</p>}</div>
      <form
        method="post"
        onSubmit={submit}
        className="narrow-form"
        aria-describedby={error ? "profile-error" : undefined}
        noValidate
      >
        <TextField
          label="Display name"
          hint="How other members see you: on the Members page and in the audit log."
          autoComplete="name"
          {...form.field("displayName")}
        />

        <div id="profile-error" role="alert" className="form-error">
          {error}
        </div>

        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Saving..." : "Save name"}
        </button>
      </form>
    </section>
  );
}
