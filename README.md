# Context

This is the UI component of Fintekkers that provides samples on getting started with the platform. Our goal is to be open-source as much as possible, hence sharing this source code.

This UI project:

- Has a marketing front end
- Has some out-of-the-box UI pages (e.g. list portfolios; etc)

# Technologies

This project uses Svelte. For the most part it is a static website, but the UI pages that interact with the backend are server-rendered pages. This is because the Javascript ledger models implementation uses node for the APIs, and will not currently work directly out of the browser. We may add that capability down the line if there is demand.

## Getting started

Clone this repo, then run:

npm install
cd fin-ui
npm run dev

## Sign-in and API keys

Data pages call broker-service over gRPC with the user's API key (`x-api-key`),
which the server keeps in the `ft_api_key` cookie after sign-in.

- **Email and password** (`/login`, `/register`): broker's `Auth/Login` and
  `Auth/Register` return the key.
- **Google SSO** (`/login/google`): after Google verifies the email, the server
  calls broker's `Auth/ProvisionApiKey`. A first sign-in creates the account
  and its key. For a returning user, broker only hands out the existing key to
  a trusted caller, so the UI server sends `BROKER_ADMIN_KEY` as the
  `x-admin-key` header (`src/lib/grpc-auth.ts`, `brokerProvisionApiKey`).
  Broker returns the user's current key, or a new one if it has expired.

`BROKER_ADMIN_KEY` must match broker-service's value. Anyone holding it can get
any user's API key, so it lives only in server-side environment files, never
in the repo or the browser. If it is unset, returning SSO users get no API key
and `/data/profile` shows "No API key available".

On the Horizon host both services read it from `/etc/fintekkers/admin-key.env`
(root-only), loaded by systemd drop-ins (`fintekkers-ui.service.d/admin-key.conf`
and `fintekkers-broker.service.d/admin-key.conf`). To rotate it, write a new
random value there (e.g. `openssl rand -hex 32`) and restart both services.

Google SSO also sends the sign-up code, read from `FINTEKKERS_SIGNUP_CODE`
(US-446). It has no default: unset, Google SSO users sign in with no API key.
On the Horizon host it lives in `/etc/fintekkers/ui-signup.env` (root-only),
loaded by the drop-in `fintekkers-ui.service.d/signup-code.conf`. The code is
never in the repo; `scripts/checks/signup-code-literal.sh` fails the checks on
a sign-up code literal in source. The `/register` form still sends the code the
user typed.

## Seeding a customer tenant's securities

`scripts/seed-tenant-securities.ts` (US-447) copies named securities from
tenant `production` into a customer tenant, with the same UUIDs. Run it with
`scripts/seed-tenant.sh`, which puts a seed-role tenant proxy in front of the
broker. The proxy forwards only that tenant, plus `production` for the
read-only `Security/Search`. It checks the proxy's log afterwards and prints
the log's path for audit.

```sh
set -a; . /etc/fintekkers/ui-seed-tenant.env; set +a
bash scripts/seed-tenant.sh --tenant giftgrove --securities TBIL,USD
bash scripts/seed-tenant.sh --tenant giftgrove --file giftgrove.txt
```

- `--tenant <name>`: required. `production`, `test` (the e2e seed's tenant,
  `npm run seed:e2e`) and a name not matching `^[a-z0-9][a-z0-9_-]*$` are
  refused with exit 2 before any broker call.
- `--securities A,B` or `--file <path>`: pass exactly one. A file has one
  entry per line; blank lines and `#` comments are skipped. Both give the same
  requests for the same list.
- An entry is `[TYPE:]VALUE`, where TYPE is an `IdentifierTypeProto` name, e.g.
  `CUSIP:912797SU2`. A bare ISO 4217 code such as `USD` is `CASH`; any other bare
  value, such as `TBIL`, is `EXCH_TICKER`.
- `FT_SEED_API_KEY`: the key, from env only. It must be an `internal` key,
  because a `customer` key cannot read `production`. On the Horizon host it
  lives in `/etc/fintekkers/ui-seed-tenant.env`; it is never in the repo.

It makes one `Security/Search` per entry in `production`, then one in the
target tenant. It stops before writing if an entry matches no security or
more than one, or if the target holds a listed identifier under another
UUID. It also stops if a security to copy links one the target lacks, such as
an issuer or look-through holding, and lists those links without copying
them. Otherwise it creates only what the target lacks. It never updates or
deletes, so a second run writes nothing. Exit codes: 0 done, 1 failed or
stopped, 2 refused.

## Publishing

Currently this code is deployed periodically to AWS. We may automate if there is reason to (e.g. publish when a new release version in Github is created)
