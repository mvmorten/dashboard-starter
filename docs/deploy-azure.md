# Deploying to Azure

How dashboard-starter goes live: one Azure App Service runs the API and serves the React app, one Azure SQL database holds the data, a storage account and a Key Vault keep the keys behind the sign-in cookie, and GitHub Actions deploys every merge to `main`.

```
GitHub: merge to main
  -> CI (ci.yml): build, lint, schema checks against a real SQL Server
  -> Deploy (deploy.yml): build, migrate, app login, configure, deploy, health check
       -> Azure App Service (Linux, .NET 10): API + React build in wwwroot
       -> Azure SQL Database
       -> Storage + Key Vault: Data Protection keys (the sign-in cookie's encryption keys)
```

Setup is a handful of commands you run once. After that, deploying is merging a pull request.

## What you need

- An Azure subscription. A Visual Studio (MSDN) subscription's monthly credit covers this comfortably.
- Owner (or User Access Administrator) on the resource group, because the Bicep file grants the web app access to its key storage. Owning the subscription covers it.
- The [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), signed in with `az login`.
- Admin rights on your GitHub repo (yours, or your fork).

The commands below are bash, and steps 3 and 4 also use the [GitHub CLI](https://cli.github.com/) (`gh auth login` once). On Windows, run them in Git Bash or WSL, or adjust the variable syntax for PowerShell. In Git Bash, run `export MSYS_NO_PATHCONV=1` first: Git Bash rewrites arguments that start with `/` into Windows paths, which breaks the `--scope /subscriptions/...` argument in step 3.

## 1. Pick names

```bash
RG=dashboard-starter-demo          # resource group
APP=dashboard-starter-demo         # web app name: <APP>.azurewebsites.net, unique across Azure
LOCATION=westus3                   # any region; westus3 is Phoenix
REPO=mvmorten/dashboard-starter    # your GitHub owner/repo
```

The SQL server is named `<APP>-sql` and the App Service plan `<APP>-plan`.

## 2. Create the Azure resources

Make two passwords first: one for the SQL admin login (schema changes only) and one for the API's own login (data only). Avoid `;`, `'`, and `"`, which would need escaping inside a connection string. A long random value is easiest:

```bash
SQL_ADMIN_PASSWORD="$(openssl rand -base64 24)Aa1!"
APP_DB_PASSWORD="$(openssl rand -base64 24)Aa1!"
```

(The `Aa1!` suffix guarantees SQL Server's complexity rules are met.) Keep both; they go into GitHub in step 4.

Then create the group and run the Bicep file:

```bash
az group create --name $RG --location $LOCATION

az deployment group create --resource-group $RG --template-file infra/main.bicep \
  --parameters appName=$APP sqlAdminPassword="$SQL_ADMIN_PASSWORD"
```

[`infra/main.bicep`](../infra/main.bicep) creates the App Service plan (B1, Linux), the web app (.NET 10, HTTPS only, with a managed identity), the SQL server, its firewall rule for Azure services, the database, and the Data Protection key storage (below). It doesn't create the schema or hold any connection string; the deploy workflow does both. Run it again whenever the file changes. It only changes what's different.

**Data Protection keys.** ASP.NET Core encrypts the sign-in and antiforgery cookies with keys of its own. Left in the container, they'd be replaced on every deploy, and everyone would be signed out. So the Bicep file also creates a storage account (`dp<hash>`) that holds the key ring as one blob, and a Key Vault (`kv<hash>`) with an RSA key that encrypts every key in that blob. The RSA key never leaves the vault: someone who copies the blob still can't read the keys. The web app reaches both with its managed identity and two narrow roles: read and write that one blob container, and wrap and unwrap with the vault's keys. There are no secrets in its settings. Cost: cents a month. The deploy finds both resources by their `purpose: dataprotection` tag.

**Already deployed before step 5?** Run the `az deployment group create` command above again before merging step 5. The deploy stops with a message if the key storage is missing. Role assignments can take a few minutes to apply, so if the first deploy after that fails its health check with a Data Protection error in the log, run CI on `main` again.

**Basic or free database?** By default the database is Basic: always on, a few dollars a month, and every request answers straight away. To pay nothing, add `useFreeDatabase=true` to the parameters for Azure SQL's [free offer](https://learn.microsoft.com/azure/azure-sql/database/free-offer) instead: serverless, one per subscription, with a monthly allowance of compute and 32 GB of storage. The catch is that it pauses after an hour without connections, and the first request after a pause waits while it wakes up (up to about a minute). If the allowance runs out, it pauses until next month instead of billing. Fine for a personal sandbox, not great for a public demo. Decide before the first run if you can; switching later works, but it's a change to a live database.

**Check the runtime.** The template asks for `DOTNETCORE|10.0`. If the deployment complains about it, see what your region offers with `az webapp list-runtimes --os linux | grep DOTNET`.

## 3. Let GitHub deploy without a password

GitHub Actions signs in to Azure with OpenID Connect: GitHub vouches for "a deploy job in this repo, in the `demo` environment", and Azure is told to trust exactly that. No Azure secret is stored in GitHub.

```bash
SUBSCRIPTION_ID=$(az account show --query id --output tsv)
TENANT_ID=$(az account show --query tenantId --output tsv)

# An identity for the deploy workflow.
CLIENT_ID=$(az ad app create --display-name "$APP-deploy" --query appId --output tsv)
az ad sp create --id $CLIENT_ID

# Trust GitHub tokens from this repo's "demo" environment, and nothing else.
# The subject names the repo by its numeric IDs as well as its name (see below).
OWNER_ID=$(gh api repos/$REPO --jq .owner.id)
REPO_ID=$(gh api repos/$REPO --jq .id)
SUBJECT="repo:${REPO%%/*}@$OWNER_ID/${REPO#*/}@$REPO_ID:environment:demo"
echo $SUBJECT

az ad app federated-credential create --id $CLIENT_ID --parameters "{
  \"name\": \"github-demo\",
  \"issuer\": \"https://token.actions.githubusercontent.com\",
  \"subject\": \"$SUBJECT\",
  \"audiences\": [\"api://AzureADTokenExchange\"]
}"

# Allow it to manage this resource group only.
az role assignment create --assignee $CLIENT_ID --role Contributor \
  --scope /subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG
```

**The subject must match exactly.** GitHub puts the repo in the token as `repo:<owner>@<owner id>/<repo>@<repo id>:environment:demo`, for example `repo:mvmorten@12057764/dashboard-starter@1427632484:environment:demo`. The IDs mean that if the repo is renamed or transferred, whoever takes over the old name can't deploy with this credential. Older repos may still send the plain form, `repo:mvmorten/dashboard-starter:environment:demo`. If the deploy's "Sign in to Azure" step fails with `AADSTS700213: No matching federated identity record found for presented assertion subject '...'`, the error quotes the subject GitHub actually sent. Put that exact value in the credential:

```bash
az ad app federated-credential update --id $CLIENT_ID --federated-credential-id github-demo --parameters "{
  \"name\": \"github-demo\",
  \"issuer\": \"https://token.actions.githubusercontent.com\",
  \"subject\": \"<subject from the error>\",
  \"audiences\": [\"api://AzureADTokenExchange\"]
}"
```

Contributor on one resource group is enough to add and remove the temporary firewall rule, set app settings, and deploy code. It can't touch anything else in the subscription.

## 4. Configure GitHub

In the repo, **Settings > Environments > New environment**, name it `demo`. Under **Deployment branches and tags**, choose **Selected branches** and add `main`, so nothing but `main` can ever deploy.

Add two **environment secrets** to `demo`:

| Secret | Value |
| --- | --- |
| `SQL_ADMIN_PASSWORD` | `$SQL_ADMIN_PASSWORD` from step 2 |
| `APP_DB_PASSWORD` | `$APP_DB_PASSWORD` from step 2 |

Then **Settings > Secrets and variables > Actions > Variables**, add these **repository variables** (repository, not environment: CI reads `AZURE_WEBAPP_NAME` to decide whether to deploy at all):

| Variable | Value |
| --- | --- |
| `AZURE_CLIENT_ID` | `$CLIENT_ID` |
| `AZURE_TENANT_ID` | `$TENANT_ID` |
| `AZURE_SUBSCRIPTION_ID` | `$SUBSCRIPTION_ID` |
| `AZURE_RESOURCE_GROUP` | `$RG` |
| `AZURE_WEBAPP_NAME` | `$APP` |
| `CANONICAL_HOST` | Leave unset for now (see step 6) |
| `DEMO_ENABLED` | `true` for a public demo: the sign-in page gets "Try the demo", a private sandbox per visitor. Leave unset otherwise |
| `EMAIL_ENABLED` | `true` to send password reset emails; leave unset for now (see step 7) |
| `EMAIL_FROM` | The sender, for example `Dashboard Starter <noreply@notify.example.com>` (see step 7) |

None of the variables are secret: they say where to deploy, not how to get in. With the GitHub CLI it's quicker:

```bash
gh secret set SQL_ADMIN_PASSWORD --env demo --body "$SQL_ADMIN_PASSWORD"
gh secret set APP_DB_PASSWORD --env demo --body "$APP_DB_PASSWORD"
gh variable set AZURE_CLIENT_ID --body "$CLIENT_ID"
gh variable set AZURE_TENANT_ID --body "$TENANT_ID"
gh variable set AZURE_SUBSCRIPTION_ID --body "$SUBSCRIPTION_ID"
gh variable set AZURE_RESOURCE_GROUP --body "$RG"
gh variable set AZURE_WEBAPP_NAME --body "$APP"
```

(Create the `demo` environment and its branch rule in the web UI first.)

## 5. Deploy

Merge anything to `main`. To redeploy the current `main` without a new commit, open **Actions > CI > Run workflow** on `main` (or `gh workflow run ci.yml --ref main`): it runs every check again, then deploys. The deploy job:

1. Stamps the build with CI's run number, the commit, and the time, then builds the React app and publishes the API with the build in `wwwroot`. Both halves carry the same stamp.
2. Signs in to Azure (step 3) and opens the SQL firewall to the runner's IP address for the length of the job.
3. Runs `src/Db migrate` with the admin login, retrying while a paused database wakes up.
4. Runs `src/Db app-user`, which creates the API's login (or resets its password) with data access only.
5. Closes the firewall again, even if a step failed.
6. Sets the app settings: the connection string (the API's login, not the admin), `CanonicalHost`, `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true` (so the app sees HTTPS and each visitor's IP behind App Service's front end), where the Data Protection keys live, `Demo__SandboxesEnabled` (`true` when `DEMO_ENABLED` is), and, if `EMAIL_ENABLED` is `true`, the sender and Resend key for password reset emails (step 7). With email on, it first checks the settings and the domain's DNS records, and stops if something is missing.
7. Deploys the zip and waits for `/api/health` to report healthy **and** the commit it just deployed. Healthy alone could be the previous version, still answering while the new one starts.

Then open `https://<APP>.azurewebsites.net`. The Health page shows the build number and commit. If a deploy lands while a tab is open, the page notices on its next health check and offers a reload.

Forks: CI skips the deploy job unless `AZURE_WEBAPP_NAME` is set, so a fork stays green without any Azure setup.

## 6. Custom domain (optional)

To serve the app on your own domain, for example `dashboard.example.com`, with a second name that redirects to it:

1. At your DNS provider, for each host name add:
   - a `CNAME` record from the name (`dashboard`) to `<APP>.azurewebsites.net`, and
   - a `TXT` record `asuid.dashboard` holding the value of
     `az webapp show --resource-group $RG --name $APP --query customDomainVerificationId --output tsv`.
2. Add each host name and a free App Service managed certificate:

   ```bash
   HOST=dashboard.example.com
   az webapp config hostname add --resource-group $RG --webapp-name $APP --hostname $HOST
   THUMBPRINT=$(az webapp config ssl create --resource-group $RG --name $APP --hostname $HOST \
     --query thumbprint --output tsv)
   az webapp config ssl bind --resource-group $RG --name $APP \
     --certificate-thumbprint $THUMBPRINT --ssl-type SNI
   ```

3. Set the repository variable `CANONICAL_HOST` to the main name (`dashboard.example.com`) and run CI on `main` by hand to redeploy.

With `CanonicalHost` set, the API permanently redirects every other host name, including `<APP>.azurewebsites.net`, to the canonical one. That matters from step 5 (authentication) on: cookies belong to one host, so a user who signed in on one name would be signed out on another. `/api/health` is answered on every host, so health checks keep working on the default name.

The certificates renew automatically. Host names and certificates aren't in the Bicep file, so rerunning it leaves them alone.

## 7. Email (optional)

Password reset sends an email with a one-time link. The app sends it through [Resend](https://resend.com), called over its REST API with a plain `HttpClient`: no package, and nothing Azure-specific, so it works the same from any host. Without email set up, the app still runs: the sign-in page hides "Forgot password?", and nothing is sent.

Email needs a custom domain first (step 6). Reset links are built from `CANONICAL_HOST`, never from the request, so a forged `Host` header can't point a link at someone else's site.

1. **Pick a sending subdomain**, for example `notify.example.com`. Use a subdomain, not your bare domain: it keeps this app's sending reputation separate, and leaves any mail you already handle on the bare domain alone. It can't be the app's own host name either: that one is a `CNAME`, and a `CNAME` can't have other records next to it.
2. **Add the domain in Resend.** Create an account, then **Domains > Add domain**: the subdomain, and the region nearest your app (`us-east-1` for this repo's demo). Leave open and click tracking off: password emails shouldn't carry tracking links or pixels.
3. **Add the DNS records** Resend shows, exactly as it shows them: Resend has changed their shape before, so its domain page is the source of truth, not this table. In November 2026 they looked like this. Names are relative to your zone (`example.com`); with Cloudflare, set every record to **DNS only** (gray cloud), since a proxied record isn't visible to mail servers. (Resend's **Auto configure** button can add them to Cloudflare for you.)

   | Type | Name | Value | Why |
   | --- | --- | --- | --- |
   | `TXT` | `resend._domainkey.notify` | `p=...` (long key from Resend) | DKIM: proves the mail is really from you |
   | `CNAME` | `send.notify` | `send.forge.rmta.net` | SPF and bounces: points the bounce domain at Resend, which publishes its SPF and MX records there |
   | `CNAME` | `rsend.notify` | `rsend.forge.rmta.net` | The same, for Resend's second sending route |
   | `TXT` | `_dmarc.notify` | `v=DMARC1; p=none;` | DMARC: not required by Resend, but Gmail and Outlook trust mail more with one. Start with `p=none` and tighten later |

   Older Resend setups use an `MX` and an SPF `TXT` record on `send.notify` instead of the `CNAME`s; either works.

   Then click **Verify DNS Records** in Resend and wait for the domain to show **Verified** (minutes, usually; up to 72 hours).
4. **Check the records from outside** before the first deploy with email on. The deploy runs these same checks and stops if one comes back without a DKIM key, an MX record, or a `v=spf1` record (through the `CNAME`, if there is one):

   ```bash
   dig +short TXT resend._domainkey.notify.example.com
   dig +short MX send.notify.example.com
   dig +short TXT send.notify.example.com
   ```

5. **Create an API key** in Resend: **API Keys > Create**, permission **Sending access**, restricted to the one domain. The app only ever sends, so that's all the key can do; if it leaks, it can't read your account or send from another domain.
6. **Give GitHub the key and turn email on:**

   ```bash
   gh secret set RESEND_API_KEY --env demo --body "re_..."
   gh variable set EMAIL_FROM --body "Dashboard Starter <noreply@notify.example.com>"
   gh variable set EMAIL_ENABLED --body true
   ```

   Then run CI on `main` by hand to redeploy. The deploy checks that the key, `EMAIL_FROM` and `CANONICAL_HOST` are set and that the DNS records above resolve, and stops with a message if not. The key it can't check this way (a sending key can't read the domain's status), so confirm **Verified** in Resend yourself.

To turn email off again, remove `EMAIL_ENABLED` (or set it to anything but `true`) and redeploy: the deploy clears the email settings. To use a different email service, implement `IEmailSender` in `src/Api/Email/`; nothing else in the app knows which service sends.

## Restoring the database

Azure SQL backs itself up and can restore to any point within its retention window, always to a **new** database name next to the original. Rehearse it once before you need it. The live demo's rehearsal on Dec 2, 2026 (Basic tier, 7 days kept) took 1 minute 35 seconds, and 2 minutes 25 seconds the day before; the copy matched the original on every query in step 3. Its data is throwaway and small, so the time for yours is yours to find.

```bash
SERVER=$APP-sql; DB=DashboardStarter; COPY=DashboardStarter-restore-test

# 1. What can be restored: the tier, the earliest restore point, and how many days are kept.
az sql db show --resource-group $RG --server $SERVER --name $DB \
  --query "{sku:currentServiceObjectiveName, earliest:earliestRestoreDate}" --output table
az sql db str-policy show --resource-group $RG --server $SERVER --name $DB

# 2. Restore to 30 minutes ago, under a new name, and time it.
time az sql db restore --resource-group $RG --server $SERVER --name $DB \
  --dest-name $COPY --time "$(date -u -d '30 minutes ago' +%Y-%m-%dT%H:%M:%SZ)"

# 3. Look at the copy (open the firewall to your IP first, as for SSMS below). sqlcmd asks for the
#    admin password. Run the same query against $DB and compare.
#    From the demo's run, both: 23, 0, 0, dashboard_app, 1.
sqlcmd -S $SERVER.database.windows.net -d $COPY -U dashboard_admin \
  -Q "SELECT COUNT(*) FROM dbo.SchemaVersions; SELECT COUNT(*) FROM dbo.Users; SELECT COUNT(*) FROM dbo.Tenants; SELECT name FROM sys.database_principals WHERE name = 'dashboard_app'; SELECT is_enabled FROM sys.security_policies;"

# 4. Delete the copy, and remove your firewall rule.
az sql db delete --resource-group $RG --server $SERVER --name $COPY --yes
```

- **You need the admin password, and you may not have it.** Set up as this guide does it, the password exists only in the `SQL_ADMIN_PASSWORD` secret, which can be written but not read. That was the one thing that stopped the demo's first rehearsal. Rotate it first ("Day to day" below): the server, then the secret, one straight after the other, or the next deploy fails at "Migrate the database" with a login error. The running app isn't affected; it uses its own login.
- **Check with the global tables.** Row-Level Security applies to the admin too, so `Customers` shows no rows without a tenant in `SESSION_CONTEXT`. That's the policy working, not a failed restore. A count of 0 on both sides proves little, though: the demo had no users or tenants at the time, so its rehearsal showed the schema, the app's user and the policy coming back, not rows.
- **On the free database** the copy can't also be free (one per subscription). See what tier it lands on before you start, and delete it promptly.
- **A real recovery has one more step:** the app still points at the original name. Either rename the two databases, or change `DATABASE_NAME` in `deploy.yml` and run CI on `main`.
- **Not in the database:** the Data Protection keys (Blob Storage and Key Vault). Losing them signs everyone out; it loses no data.

## Day to day

- **Rotate the API's password:** change the `APP_DB_PASSWORD` secret and run CI on `main`. `app-user` resets the login's password and the app gets the new connection string in the same run.
- **Rotate the admin password:** `az sql server update --resource-group $RG --name $APP-sql --admin-password "<new>"`, then update `SQL_ADMIN_PASSWORD`.
- **Logs:** `az webapp log tail --resource-group $RG --name $APP`, or **Log stream** in the portal. The app writes JSON, one object per line. To find a reported error, search for its reference: every line that request wrote has it as `TraceId`.
- **Keeping logs:** the container log is small and rotates. To search and keep them, create a Log Analytics workspace and add a diagnostic setting (billed by volume, so it isn't in the Bicep file): `az monitor diagnostic-settings create --name logs --resource $(az webapp show --resource-group $RG --name $APP --query id --output tsv) --workspace <workspace id> --logs '[{"category":"AppServiceConsoleLogs","enabled":true}]'`. The JSON lines arrive as text in `AppServiceConsoleLogs`; `parse_json(ResultDescription)` in a query gives you `TraceId`, `LogLevel` and the rest as fields.
- **Traces and metrics:** off unless the app setting `OTEL_EXPORTER_OTLP_ENDPOINT` is set (README, "Running in production"). The deploy doesn't set it. If your collector needs a key, `OTEL_EXPORTER_OTLP_HEADERS` is a secret: add both to the `az webapp config appsettings set` line in `deploy.yml`, the key from a GitHub secret, so they live where the app's other settings do.
- **Health check:** `infra/main.bicep` sets App Service's health check path to `/api/health/live`. If you created your resources before step 15, set it on its own: `az resource update --resource-group $RG --namespace Microsoft.Web --resource-type config --parent sites/$APP --name web --set properties.healthCheckPath=/api/health/live` (do it after the step 15 code is deployed, so the path exists). Check it with `az webapp config show --resource-group $RG --name $APP --query healthCheckPath`. The shorter `az webapp config set --generic-configurations healthCheckPath=...` did not apply the setting from PowerShell, so this guide uses the form that works in every shell. `/api/health/ready` is the one to give an uptime monitor: it answers `503` when the database can't be reached.
- **Running the Bicep file again** (step 2) brings every resource in line with the file, so it also works for the line above. Pass the same parameters as the first time: `sqlAdminPassword` becomes the admin password (a different value from the `SQL_ADMIN_PASSWORD` secret breaks the next deploy's migrate step), and `useFreeDatabase` must match what you chose, or it changes the live database's tier.
- **No deployment passwords:** the Bicep file turns off user-name-and-password access for FTP and for the deployment site (Kudu), and App Service's instance-affinity cookie. The deploy workflow signs in with its federated identity and never used a password; `az webapp deploy` and `az webapp log tail` use your `az login` (Azure CLI 2.48.1 or later). What stops working is anything that needs a publish profile: FTP, local Git, and a GitHub Actions workflow that deploys with one. Created before step 15? `az resource update --resource-group $RG --namespace Microsoft.Web --resource-type basicPublishingCredentialsPolicies --parent sites/$APP --name scm --set properties.allow=false`, the same with `--name ftp`, and `az webapp update --resource-group $RG --name $APP --client-affinity-enabled false`.
- **Connect from SSMS:** add your IP under the SQL server's **Networking** settings, connect to `<APP>-sql.database.windows.net` with the admin login, and remove the rule when done. If you chose the free database, an open SSMS connection keeps it awake and uses up its monthly allowance.
- **Create a user:** there's no sign-up page. Open the database firewall to your IP (as for SSMS), then run the Db runner against Azure with the admin connection string: `DOTNET_ENVIRONMENT=Production ConnectionStrings__Default='<admin connection string>' dotnet run --no-launch-profile --project src/Db -- create-user --email you@example.com --name "Your Name" --tenant "Your Tenant"`. It prompts for the password. `set-password` works the same way. Keep `--no-launch-profile`: without it, the runner's launch profile switches the environment to Development.
- **Tear it all down:** `az group delete --name $RG`. Then delete the `$APP-deploy` app registration (`az ad app delete --id $CLIENT_ID`), and purge the Key Vault, which Azure keeps for 7 days after deletion and which would block recreating the group under the same name: `az keyvault purge --name kv<hash>` (`az keyvault list-deleted` shows the name).
