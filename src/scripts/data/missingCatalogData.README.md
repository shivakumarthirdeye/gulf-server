# Missing catalog additions

Source: `Missing brands.xlsx` supplied for this import. The JSON contains reviewed rows from all six sheets, with original sheet names and row numbers. It is bundled with the script; the Excel file and any Excel parsing dependencies are not needed when running it.

## Run from gulf-server

```powershell
npm run seed:missing-catalog:validate
npm run seed:missing-catalog:dry -- --report ./tmp/missing-catalog-dry.json
npm run seed:missing-catalog -- --report ./tmp/missing-catalog-applied.json
```

Validation works offline. Dry-run and apply use the project's existing `MONGO_URI` configuration. Direct invocation without flags also defaults to dry-run. The report is optional and must point to a separate JSON file.

## Reviewed decisions

- Use `Riddara` for new brand records. Existing `Radar` or `Riddara / Radar` is treated as an alias and reused without renaming it. Multiple live alias matches block the import for manual resolution.
- Yamaha WR450F is included only as a Motorcycle model, with no variant. Its Buggy exclusion row is omitted and its Motorcycle `Standard` variant is omitted. Existing database variants are preserved.
- Motorbikes maps to Motorcycles; category aliases, parent groups and form types follow the catalog conventions.
- Brand/model blank cells were filled only within their original sections. Section headings and repeated column headers are not records. Unicode names are preserved.
- Reviewed totals: 6 categories, 209 category-scoped brands, 1,541 models, 2,334 variants. These are source totals; database insert counts depend on existing records.

## Matching and writes

Names are matched using Unicode NFC normalization, trimmed/collapsed whitespace and case-insensitive comparison within their parent category/brand/model. Similar spellings are not automatically merged. Existing IDs, names, media, translations and statuses are preserved. Missing categories are created with their specified parent group and form type; existing categories with another/empty form type are reported as conflicts.

The script plans all insertions and validates new documents before writing. Ambiguous, inactive or only-deleted matches block apply before any catalog writes. A live match can be reused when an older deleted match also exists. Resolve conflicts separately and rerun dry-run.

Apply inserts in hierarchy order. It does not delete, rename, reactivate or update existing records. A repeat run adds only records still missing, including after a partial failure. Reports include planned operations, source references and inserted IDs. A failure report records successful inserts before the error; a forced process termination may prevent the final report from being saved. Imports are not one transaction: earlier successful inserts remain on failure.

Run one catalog import at a time with catalog editing paused. Existing schema name indexes are not unique, so concurrent importers/editors could create duplicates. Do not rerun the older master seed as part of this import.

## Offline checks

```powershell
node --test tests/seedMissingCatalogData.test.js
```

Checks cover source totals/exceptions, category relationships, existing model/variant additions, aliases, conflicts, reruns and partial-import recovery. No database connection is made by these tests.
