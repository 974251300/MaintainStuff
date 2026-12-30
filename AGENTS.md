# MaintainStuff development guide

This file is the persistent working context for future development sessions. Read it before changing the project, then update it when architecture, invariants, or product decisions change.

After completing a feature update or bug fix, add a short dated entry to `CHANGELOG.md` describing the changes a user would notice.

## Product direction

MaintainStuff is being adapted into a Chinese-language equipment maintenance system. The target workflow is narrower than the original general-purpose CMMS and should favor low secondary-development and maintenance cost.

Confirmed requirements:

- Support multiple devices. Each device has independent maintenance content and daily, weekly, monthly, quarterly, or annual recurrence.
- Each maintenance plan must have exactly one current unfinished task. Do not create a later task while that task remains unfinished.
- An overdue task remains open indefinitely. Show its overdue-day count and never rewrite its original due date.
- Completing a task records history and creates the next task from the actual completion date plus one calendar cycle.
- Provide a calendar showing every device's current maintenance task and retain complete execution history.
- Preserve full backup, restore, and migration support.
- The operator-facing UI should be Chinese.

Do not silently reinterpret month, quarter, or year as a fixed number of days. Calendar recurrence must use calendar arithmetic with a documented end-of-month rule.

## Current architecture

The application has no third-party runtime dependencies and targets Node.js 24+.

- `server/index.js`: Node HTTP server and path-safe static-file serving.
- `server/routes.js`: JSON API, authorization, same-origin mutation checks, serialized writes, imports, and exports.
- `server/store.js`: JSON persistence using write-to-temp then atomic rename. The default live file is `data/maintainstuff.json`; `MAINTAINSTUFF_DATA` overrides it.
- `server/scope.js`: factory/workshop access normalization, numeric account-removal rank, and record visibility checks.
- `server/config.js`: declarative collection schemas, labels, fields, actions, metrics, theme, and seed data.
- `server/domain.js`: validation, entity lifecycle, workflows, analytics, backup/restore validation, and recurrence logic.
- `public/contracts.js`: role permissions plus shared search/sort behavior used by browser and server.
- `public/app.js`: dependency-free single-page UI with one in-memory `ui` state object and string-template rendering.
- `public/styles.css`: all application styling and responsive behavior.
- `public/vendor/fullcalendar`: locally vendored FullCalendar 7.0.2 standard bundle, base CSS, Simplified Chinese locale, and MIT license. It powers the calendar mechanics; keep product rendering and maintenance rules in first-party files.
- `tests/`: Node test-runner coverage for domain rules, HTTP behavior, and shared contracts.

The server returns the entire shaped workspace from `GET /api/state`. Most mutations also return the entire shaped workspace, which the browser assigns to `ui.data` before re-rendering.

## Existing data model and behavior

Core collections are `assets`, `workOrders`, `preventiveSchedules`, `inspections`, `parts`, and `meterReadings`; `activity` is the append-only audit ledger.

Preventive linkage currently works through `workOrders.preventiveScheduleId`:

- `generatePreventiveWork()` in `server/domain.js` refuses to create a second open work order for the same schedule.
- It is currently invoked only through the manual `generate-pm-work` action.
- `preventiveDueDate()` currently changes an overdue schedule's generated work-order due date to today. This violates the target requirement and must be removed during the recurrence redesign.
- `completeWorkOrder()` sets completion to the workspace-local current date, calls `advancePreventiveSchedule()`, and updates the linked schedule.
- `advancePreventiveSchedule()` currently uses `intervalDays` and `addDays()`. It does not support true calendar months, quarters, or years.
- Cancelling a preventive work order does not create a replacement and needs an explicit product decision in the redesign.

Existing strengths worth preserving:

- Atomic single-file persistence and configurable data path.
- Serialized API mutations, stable IDs, server-side validation, and role enforcement.
- Duplicate-open-PM prevention.
- Append-only activity merging during restore.
- Full JSON workspace export/import plus collection JSON/CSV exports.
- Validation of imported relation graphs, timestamps, identifiers, canonical costs, and stock-operation idempotency.

Current asset-entry decisions:

- Required fields are asset name, factory, workshop, status, criticality, and category. Specific location (`location`) is optional. Legacy assets without factory/workshop remain owner-only until a person assigns their real location.
- Site/location group (`site`) is optional and defaults to the workspace option `地球` for new records.
- The operator asset form shows factory, workshop, and specific location. Legacy `site` remains stored/importable but is hidden from the asset form and inspector; new records retain the first configured site as a compatibility value.
- Asset tag is user-editable but automatically receives the next `EQ-0001` style identifier when left blank.
- Owner, meter value, and meter unit are optional.
- Asset category and status remain fixed configuration options for now; categories include `实验类` and `检验类`.
- The asset list uses two optional, ordered filter conditions instead of a visible sort selector. The second condition is disabled until the first has a selected value. It cannot repeat the first field; after first choosing workshop, factory is unavailable as a second field, while first choosing factory may be followed by workshop. Second values are drawn from records matching the first condition. Keep a stable asset-tag ascending internal order and apply both conditions to table display and CSV/JSON export. Browser table preferences store the second field/value; ignore legacy saved asset sort values.
- The live development data includes four sample assets: `1号链接`, `2号机械手`, `3号摄像头`, and `4号传送带`.

## Target invariants for the redesign

Enforce these on the server, not only in the UI:

1. An active maintenance plan has one and only one current open task after creation or completion, unless the plan is paused or retired.
2. There can never be two non-completed/non-cancelled current tasks for one plan.
3. Task `dueDate` is immutable after automatic creation. In particular, viewing, refreshing, or running generation logic must not move an overdue date.
4. Overdue days are derived from workspace-local today minus the stored due date; do not persist a counter that can become stale.
   In the calendar UI, overdue recurring plans are visually rolled forward into today's cell so current work is visible, while retaining and displaying the immutable original due date. Overdue single-date plans remain on their specified calendar date.
5. Completing the current task uses the actual completion date as the recurrence anchor and atomically creates its successor.
6. Calendar units are persisted explicitly (`day`, `week`, `month`, `quarter`, `year`) with a positive interval count.
7. Completed tasks remain durable history and remain portable through backup/restore.
8. Automatic task creation must be idempotent and safe under the existing serialized mutation queue.

Any schema change must include normalization/migration for existing `intervalDays` data and a schema-version strategy for exported snapshots.

## Development approach

- Put business invariants and calendar arithmetic in `server/domain.js`; keep `public/app.js` concerned with presentation and user input.
- Keep collection metadata declarative in `server/config.js` where practical, but do not force complex calendar UI into generic field rendering if a focused view is clearer.
- Extend tests before or alongside recurrence changes. Cover overdue immutability, one-open-task enforcement, actual-completion anchoring, month-end/leap-year arithmetic, automatic successor creation, and import migration.
- Treat `data/maintainstuff.json` as live user data. Tests must use temporary files through `MAINTAINSTUFF_DATA`; never rewrite live data as a test fixture.
- Preserve unrelated existing behavior unless a product decision explicitly removes it.
- Keep the plan calendar as the default landing page. The original dashboard remains available as a secondary view and should not be deleted yet.
- The dashboard does not show generic create-record quick actions; device, inspection, maintenance-plan, and part creation belong in their focused workflows.
- Hide the legacy `preventiveSchedules` collection from primary navigation because device maintenance items are the operator-facing plan editor. Retain its data model, APIs, and legacy view for compatibility and migration rather than deleting them.
- During the business-model redesign, primary navigation exposes only the plan calendar, assets, parts, activity, and settings. The legacy dashboard, general work-order, inspection, preventive-schedule, and meter-reading views are hidden but retained temporarily until replacement maintenance-record, fault-ticket, inspection-checklist, and calibration models are implemented and migrated.
- Third-party files under `public/vendor` are excluded from first-party unfinished-marker and secret scans; do not edit minified vendor files to implement product behavior.
- Update this file and user-facing documentation after material design decisions.

## Permission identity decision

- Permission identities are editable letter-and-number templates, not fixed hierarchical privilege levels. A1–A5 remain the initial templates; the owner may add IDs such as A6, B2, C3, or A123456. A new template starts with no permissions. Each template has an optional 500-character use-case remark stored in `permissionProfileNotes`; older snapshots without notes normalize to empty notes. The system owner is displayed as A4 but is identified by the separate server-side `systemOwner` flag and retains recovery authority regardless of the A4 template.
- Only the system owner can create/edit templates, approve or reject pending accounts, or change an active account's assigned identity. Rejected applicants may submit again with the same username. Approval and reassignment may use any existing template. Effective permissions are resolved from the persisted template for every request; UI checks only mirror server enforcement.
- Template and account identity changes are written to the audit ledger. Full JSON workspace snapshots include the templates but exclude user credentials and sessions. Schema versions 1 and 2 accept optional profile fields so older snapshots import with defaults. Full workspace imports are now restricted to the owner.
- The permissions page has an in-page copy/paste buffer for checkbox selections. Pasting changes only the unsaved form; the owner must review and save the destination template. The remark is not copied. The page header shows the current user's name and display identity plus an account-management button with a red pending count badge. Its dialog has separate approval and account-management tabs, opening on approval; the management tab initially shows only search, and displays accounts after name, username, or identity search. The sidebar card shows the current user's name and display identity with an icon-only logout control.
- Permission IDs do not automatically grant business capabilities. For account disable, restore, or removal, compare their numeric suffix: smaller numbers outrank larger numbers across A/B/C prefixes. `manage:users` must be explicitly granted to non-owners; they may manage only lower-ranked accounts whose assigned factory/workshop scope is wholly within their own. The owner can manage any other account regardless of displayed A4. Disabling changes status to `disabled`, revokes all sessions, and shows `身份已被冻结` on login. Restoring changes status to `active`; old sessions stay revoked. Deletion changes status to `removed`, clears password hash and individual grants, revokes all sessions, and permits a new registration with that username. Every action is audited.
- Every non-owner account has an `accessScope` of whole factories and/or factory/workshop pairs. Owner approval and later scope edits assign it; each selected location must currently contain an unarchived device with a completed factory/workshop address. The UI derives choices only from those devices; arbitrary typed locations are not accepted. Accounts without an assigned scope have no device access. Factory/workshop are required for newly created or edited assets. Old assets normalize with blank location fields and remain owner-only until corrected, without inventing a location. Scope enforcement belongs to `server/scope.js` and `server/routes.js` for reads, exports, and writes, including asset-linked records. Unlinked spare parts are shared; a linked part master can be changed by a non-owner only if they cover every linked asset. Full workspace import/export and workspace settings are owner-only. Snapshot schema version 2 stores asset location fields; version 1 remains importable and missing values stay blank.
- `public/contracts.js` is the permission catalog: add a stable key and Chinese label to `PERMISSION_GROUPS` when adding a capability, then guard its server route with that exact key and use `hasPermission` for the UI affordance. New catalog keys are denied to existing profiles until the owner grants them. Bump `PERMISSION_CATALOG_VERSION` for catalog changes; for a renamed key, add an entry to `PERMISSION_ALIASES` so old profiles and backups migrate. Unknown but well-formed keys are retained in storage and backups, but never authorized while absent from the catalog. Do not silently grant new permissions during an upgrade.

## Scale and storage decision

- Expected usage is small: roughly 10 active users, potentially around 20 additional read-only viewers, and only 3–4 users with edit permission.
- Keep the current JSON store during product development. Treat it as the application's database for now and do not spend development time on a database migration prematurely.
- Continue to preserve the storage boundary in `server/store.js` so a later move to SQLite, PostgreSQL, or another adapter remains possible without rewriting domain behavior or the UI.
- Deployment must still use one Node.js writer process and persistent storage for the JSON file. Revisit the storage engine only when real usage, data volume, concurrency, hosting topology, or operational requirements justify it.

## Authentication and permission decision

- The application now uses real server-side accounts and HttpOnly login sessions instead of the former editable local-operator selector. Passwords are stored only as salted `scrypt` hashes; raw passwords and login tokens must never enter shaped browser state or activity metadata.
- On a workspace with no active system owner, the only available action is creating the first system owner. Do not infer initialization merely from the presence of pending or disabled users; an early registration must not block owner bootstrap. The owner is deliberately displayed as A4 rather than revealing a visibly highest identity. Authority is determined by the separate server-only `systemOwner` flag, not by the displayed A4 label; an ordinary A4 must never inherit owner authority. Legacy first-owner A1 records migrate to displayed A4 automatically. Later registration collects real name, account name, password, repeated password, and a ten-minute, one-use image-digit verification challenge rendered as SVG paths. New registrations remain `pending` until approved.
- Registration validates fields below their inputs after blur and again at submission. A failed request displays its error in place and preserves the form values, including passwords in the current DOM; it never persists passwords in browser storage. Refreshing or failing the image challenge replaces only the challenge and answer, retaining all other fields. The captcha is a lightweight self-hosted friction measure, not a substitute for rate limiting when exposed publicly.
- The first implementation centralizes account approval under the system owner. The owner may approve an applicant with any existing letter-and-number identity. Lower-level account creation/delegation is deliberately disabled for now, but user records retain `level` and `permissions` fields so constrained delegation can be added later.
- Non-owner compatibility mapping remains A1 → Administrator, A2 → Maintenance manager, A3 → Planner, A4 → Technician, and A5 → Viewer for legacy views; new letter-and-number identities map to Viewer for compatibility. Actual business authorization uses the saved template, not this role name. The owner is always internally Administrator regardless of the displayed A4 identity. UI hiding is never sufficient authorization; every mutation remains server checked.
- Future delegation must enforce that a user can grant only permissions they currently possess. Permanent individual extra permissions require an audit event; temporary extras additionally require a reason and expiry. Identity templates and individual grants remain separate.
- The settings page keeps account approval compact in the upper-right title area; the obsolete generic workspace-rules form and duplicate current-account card are hidden from the operator UI. The workspace settings API and stored fields remain for compatibility. Data export/import and storage information stay on the page.

## Maintenance-item editor decision

- Open maintenance configuration from the device inspector with the `维护事项` button immediately after `Edit record`.
- The device inspector exposes a `备用件` button between `维护事项` and `归档`.
- Device spare parts use durable `assetSpareParts` join records. The device-scoped master-detail dialog shows only the current asset's links and stores usage location, installed quantity, recommended spare quantity, failure-impact level, assessment note, up to eight installation-position images, and asset-specific notes. Shared model, specification, product image, inventory, optional storage bin, optional supplier/contact, purchase link, lead time, and alternative models remain on the global `parts` catalog; other-device usage belongs in a catalog-level reverse lookup, not the device-scoped dialog.
- The global spare-part inspector renders its catalog-level reverse lookup under `使用设备`, after record details and immediately before recent audit history. Show at most five linked assets inline, each with asset tag and usage location; summarize overflow as `还有 N 台设备使用…`. Clicking an asset or the overflow summary opens a reused master-detail dialog whose left list contains every linked asset and whose right side reuses the device-part detail to show the shared part data plus that asset's relationship data. This does not duplicate relationship fields into the part master.
- Part category, site, and unit cost are hidden from the operator spare-part form. Category and site are not useful in the confirmed small-workshop lookup workflow, while volatile pricing should not imply a canonical current price. Retain those legacy fields for import compatibility, but do not require category/site, preserve existing hidden values during edits, and use zero only as the compatibility default for new records. Alternative models are optional and entered one per line.
- A spare part must be linked to at least one asset in the operator workflow. The shared spare-part editor uses a searchable multi-select asset picker, shows selected assets as chips, and renders one collapsible relationship card per asset. Device-scoped entry preselects and expands the originating asset but still permits additional assets; catalog entry starts empty. Never store a hand-typed device name as a relationship—only active asset records may be selected.
- Use a wide master-detail dialog: the left side is a compact list of the device's maintenance items, and the right side shows the selected item's schedule, steps, resources, safety notes, acceptance criteria, and media references.
- The top-right `添加` action opens a second dialog above the master-detail view. Closing the editor must return to the same device and preserve the parent dialog.
- Required editor fields are item name, plan method, first planned date, and at least one operation step. Explicit interval count/unit are additionally required for recurring plans.
- Plan method may be recurring or a single specified date. In specified-date mode the recurrence fields are hidden and persisted as empty maintenance-detail values; the compatibility `intervalDays` remains `1` until recurrence/task generation is redesigned to consume `planMode` directly.
- Optional fields are maintained component, recommended people, estimated duration, tools, consumables/spares, safety notes, acceptance criteria, per-step reference images, and an external video URL. Reference images belong to individual operation steps rather than the whole maintenance item; each step may have multiple images displayed as a four-tile grid. Keep the video URL as an item-level field and do not upload video binaries to the application server.
- In the item detail, render step images as thumbnails beneath their owning step and open the selected image in an in-app lightbox. Render video references in a separate `视频资料` section as title/source metadata plus a safe external link that opens the provider site in a new tab.
- The custom maintenance-item editor now creates durable `preventiveSchedules` records in the JSON store. Structured details include explicit interval count/unit, people, duration, operation steps with image paths, tools, consumables, safety notes, acceptance criteria, and video URL.
- The maintenance-item detail includes an `编辑` action for authorized users. It reuses the nested creation editor, pre-populates the current schedule and structured details, preserves existing per-step image paths, and saves through `PATCH /api/preventiveSchedules/:id` before returning to the same device's maintenance workspace.
- Existing recurrence workflows still consume the compatibility `intervalDays` field. The UI stores both explicit calendar units and a derived day value until recurrence arithmetic is migrated to true day/week/month/quarter/year handling.
- Spare-part creation and editing use one bilingual form from both the global parts page and the device-scoped spare-parts workspace. The device entry adds only usage location, installed quantity, recommended quantity, and device-specific notes; it does not use a separate part selector form.
- Browser-selected spare-part, repair, and maintenance-step images create a high-quality WebP preview inside the self-contained JSON workspace: accept JPEG/PNG/WebP/HEIC/HEIF sources up to 50 MB, including originals over the former 15 MB limit; resize the longest edge to at most 3200 px, encode from about 94% quality, target roughly 3 MB, and reject previews above 5 MB. Do not reintroduce the former aggressive 1600 px / 600 KB limit. HEIC/HEIF decoding is capability-based: Safari 17+ supports it natively; browsers that cannot decode the selected source must show a precise compatibility message. When external media storage is introduced, retain the original file and generate separate thumbnail/preview derivatives rather than placing originals in JSON. Each maintenance step supports at most eight images. Existing maintenance-step references may point to missing files; show a missing-image placeholder in the detail and editor, and allow removing each saved reference before saving the item.
- Spare-part product images and maintenance/install reference images open in the shared in-app viewer. The viewer supports toolbar zoom, wheel zoom, drag-to-pan at every zoom level including 100%, reset, and touch pinch zoom; these controls must continue to work when local media references are later replaced by COS/OSS URLs.

## Localization decision

- The device and spare-part list pages share a viewport-bounded table area with internal vertical scrolling and a slim scrollbar; horizontal scrolling remains available for wide columns. Selecting a row preserves the list's scroll position. Collection descriptions are localized in the UI, and the spare-part description is capped at 500 px on desktop while remaining fluid on narrow screens.

- The interface supports Simplified Chinese (`zh`) and English (`en`), selected with the compact vertical switch beside `Export workspace` and persisted per browser in `localStorage`.
- Translate system UI, system enum display values, dates, and calendar locale. Never translate user-entered asset names, procedures, addresses, work descriptions, or other business content.
- Persist canonical enum values in English; localization is display-only. Import/export data must not change when the interface language changes.
- Use `重要程度` for `Criticality`. Keep `Site` as `地点` and distinguish `Location` as `具体位置` in newly localized UI.
- Chinese localization now covers shared navigation, the schedule calendar, dashboard, asset management including the empty inspector, maintenance items, activity history, settings/data, common statuses, criticality, workspace fields, and session-role display. Continue migrating remaining legacy collection/editor text through the same centralized helpers rather than scattered language conditionals.
- The desktop sidebar can collapse to a 76 px icon-only rail. Persist this preference per browser, keep the collapse control immediately to the right of the language switch, and restore the normal horizontal navigation layout on mobile.
- Collection search, filter, sort, and archived-view choices are remembered separately per page in browser `localStorage`. This is a per-browser preference while authenticated user accounts do not exist; migrate it to per-user server storage if real accounts are introduced.

## Calendar presentation decision

- Inspection records are submitted on demand from the global or device entry. One current template per asset supplies ordered questions, standards and optional reference photos. Each answer records an explicit normal/abnormal choice, optional text and up to three optional photos. A submitted record snapshots its questions, standards and photo references and does not generate a scheduled task. Template edits require `configure:inspectionTemplates`; submissions use `create:inspections`.
- Inspection photos are stored as content-addressed files beside the workspace JSON in its `.inspection-media` directory. Operational JSON contains photo IDs and notes only. The authenticated photo endpoint checks device scope. Full snapshot export embeds the referenced images for portability and import validates their hashes before updating the workspace.

- On mobile the calendar displays a seven-column month with markers on task dates and a separate list below for the selected day. A task opens its existing detail and registration controls. Both layouts share the same event and overdue rules.

- The sidebar and device inspector open the same maintenance-record view and share the calendar's report form. All three entrances check device scope and separate permissions for today's entry, backfill, edit, and deletion. Editing changes technician, notes, and photos. Deletion archives the completed order and preserves schedule dates. Legacy work-order mutation routes must not bypass these checks.

- Keep month-view date columns at a 120 px minimum and allow the calendar panel to scroll horizontally when an expanded sidebar leaves less room. Collapsing the sidebar should give the calendar the recovered width.
- Render each maintenance plan as one dark, white-text row with a small left inset, ellipsis on overflow, and the full title in a hover tooltip. Show at most three named plans per date and summarize the remainder as `还有 N 个计划` / `N more plans`.
- Calendar clicks reuse the maintenance master-detail modal for the chosen date. The selected plan offers `添加维护记录` to users with work-order creation permission and device access. The form saves actual completion date, freeform work notes, optional technician, annotated photos and the current plan revision in a completed work order. It closes any existing open order for that occurrence and advances recurring dates from actual completion, clamping month-based cycles to the last valid day. A completed single-date plan is retired. Version history and older-version lookup are a separate feature.

## Spare-part deletion decision

- Deleting a record in the global spare-parts library is a permanent deletion, not an archive. It also removes every `assetSpareParts` relationship that points to that part.
- Removing a spare part from an individual asset deletes only that asset-to-part relationship; the shared part master remains available to other assets.
- Both destructive actions require an explicit browser confirmation.
- Historical work-order part issues and their costs remain durable after a part master is deleted. Each usage stores a name/SKU snapshot, and backup import accepts that snapshot when the former part no longer exists.

## Spare-part professional knowledge decision

- A spare part may have zero to thirty optional structured professional parameters. Ordinary users can save the record without them; knowledgeable users can add parameter name, value, optional unit, and a constraint level.
- Canonical constraint values are `required`, `compatible`, `preferred`, and `reference`, displayed as 必须一致、兼容范围、优先一致、仅供参考. These are matching semantics, not an automatic guarantee that products are interchangeable.
- Parameter names suggest existing and common terms but still allow new entries. Duplicate parameter names within one spare part are rejected. The structured data participates in the existing full-record search and remains portable through JSON backup/restore.
- Base64 image payloads must never render as record-detail text or be included in searchable text. Render a bounded thumbnail with an in-app lightbox action, and replace image data with a fixed marker when building the shared search haystack.

## Validation

In the full upstream checkout, preferred commands are:

```text
npm run typecheck
npm run lint
npm test
npm run build
npm run secret-scan
```

In this extracted workspace the `scripts/` directory is absent, so the package's lint/build/secret-scan commands currently fail with missing-module errors. Directly run the checks and tests that exist:

```text
node --check server/config.js
node --check server/domain.js
node --check server/store.js
node --check server/routes.js
node --check server/scope.js
node --check server/index.js
node --check public/contracts.js
node --check public/app.js
node --test tests/*.test.js
```

For UI work, verify both desktop (about 1280 px) and mobile (about 390 px), check the browser console, and exercise persistence through a reload.

## Current environment notes

- Default URL: `http://127.0.0.1:4221`.
- A server may already be running on port 4221; check before starting another process.
- This extracted workspace currently has no Git repository metadata available, so do not assume Git rollback or history exists.

## Device repair record decision

- The first repair workflow is retrospective: staff may record a completed or incomplete repair without dispatch, acceptance, or start-work steps. Future dispatch/workflow integration is reserved, not imposed now.
- Device inspectors open a maintenance-style master-detail repair dialog. The current asset is linked automatically; only its repair records appear. The nested editor supports create and edit, and the detail supports confirmed permanent deletion.
- Repair records are a separate `repairRecords` collection so legacy preventive work orders remain untouched. A record stores reported date, symptom, optional cause, action, items, technician, repair date, result, and follow-up. Editing descriptive items does not alter part stock.
- A repair record may include up to eight images, each stored as `{ src, note }` with its own optional 500-character explanation. Reuse the existing high-quality WebP upload/compression and in-app image viewer. The server validates image references, count, and notes for create, edit, and snapshot import; older repair records without images normalize to an empty list. Keep image payloads out of search text.
- Permission keys are separate from legacy work orders; existing non-owner templates do not receive them automatically. Scope follows the linked asset. Full snapshots use schema version 3 and import versions 1–2 with an empty repair list.
- The primary navigation includes a repair-record collection page. It reuses the existing searchable, filterable list and the device repair detail/image viewer. Creating from the global page requires choosing an active accessible asset; creating from an asset keeps its implicit link. Editing keeps the existing asset linked. Global create/edit/delete return to the global list; device-scoped actions return to the device repair dialog.

## Decisions still to make

Before implementation, agree on:

- Whether the reduced product keeps general work orders, inspections, meters, parts, roles, and cost accounting, or hides/removes some of them.
- The migration mapping from legacy arbitrary `intervalDays` values to named cycles.
- Month-end behavior (recommended: clamp to the last valid day of the target month).
- What cancelling the current maintenance task means: recreate the same due task, suspend the plan, or require a manager decision.
- Whether automatic task creation happens synchronously on plan creation/completion only, or also includes a startup reconciliation pass for imported/legacy data.

Storage is not an open decision at this stage: retain JSON until observed needs justify a replacement.

## Separate calendars
- Plan calendar shows pending plans (including overdue unfinished work); history calendar groups non-archived maintenance, inspection and repair records by actual completion/inspection/repair date, never entry timestamp. Repairs without a repair date are omitted. Both reuse desktop/mobile calendar layouts.
- `view:planCalendar` and `view:historyCalendar` are independent catalog version 6 permissions; existing profiles receive neither automatically. Owner retains access. Calendar access endpoint checks current server identity. These permissions govern calendar views, not the separate record pages or device scopes.

## Page visibility
- Catalog version 7 adds independent view permissions for assets, maintenance records, inspections, repair records, parts and activity. Desktop navigation and mobile tabs use shared canViewPage, with an allowed landing-page fallback. Settings stays accessible for account controls. View permissions control page access separately from existing mutation permissions and asset scope. Existing profiles are not automatically granted new capabilities.
- systemOwner is the hidden all-capability authority, never a username or displayed A4/A0 comparison. Owner identities expose the current full permission catalog and hasPermission authorizes future keys without manual grants. Ordinary A4 has no owner privilege. Calendar 401/403 and service failures must use distinct messages.

## Combined date calendar
- Date calendar includes the same current pending plans as plan calendar plus actual-date historical records. Viewing it requires only view:historyCalendar; independent plan-calendar permission governs its separate page. Completed history uses muted gray and pending plans retain green. Do not forecast extra recurring occurrences.
- Date clicks reuse the maintenance master-detail workspace with mixed plan/record items; each record reuses its existing detail renderer. Mobile retains list/detail/back behavior.

- Muted historical styling applies only to calendar event chips/date markers. Date-detail navigation retains its original green selection style. Apply calendar-event-recorded explicitly in eventDidMount: the vendored calendar does not propagate event classNames onto the visible role=button element.

## Historical maintenance backfill
- Maintenance records expose 补档维护记录 only with backfill:maintenanceRecords; the dedicated serialized POST /api/maintenance-records/backfill enforces the same permission and device scope. It records actual past work with immutable backfill attribution and server entry timestamps. Never generate completed work from recurrence alone.
- Backfills link an existing maintenance item without changing any current task or schedule dates; duplicate active same-item/date records are rejected and request IDs make identical retries idempotent. Metadata is portable via existing snapshot fields and cannot be rewritten through generic edits.
- The editor preserves entered text, clears occurrence-specific photos when continuing, uses calendar-arithmetic previous cycles with month-end clamp, and allows manual dates. Mini calendar shows only current asset/item records: underline today, pale green date-cell background for maintenance, and larger bold dates for backfills. The calendar panel stays white and the selected item’s cycle is displayed beside its selector. Closing remains available during saving and does not cancel the submitted request.

- Structured inspection edits update observations and results against the original question snapshot and retain its photos. Delete archives the record. Maintenance exports use scoped workspace records and existing work-order export permissions, with Excel XML date and asset filters.

- purge:assets requires asset scope, exact name, tag and matching counts. Remove linked rows including archives, preserving parts and activity.
