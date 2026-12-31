# New advertisement fallback banners: upload and rollout

## Source inventory

The uploader reads only the nine approved folders inside `gulf-server/public/ui`:

| Placement | Desktop folder | Tablet folder | Mobile folder | Designs per device |
| --- | --- | --- | --- | --- |
| Homepage | homepage banner desktop size | homepage banner tab | homepage banner phone | 6 |
| Listing | listing page banner desktop | listing page banner tab | listing page phone | 5 |
| Small advertisement | small advertisement desktop | small advertisement tab | small advertisement phone | 5 |

All 48 files are required. Source filenames must be numbered `1.png`, `2.png`, etc. JPEG and WebP inputs are also supported. Matching numbers identify the responsive versions of a design.

## Run the script

From `gulf-server`:

```powershell
npm run assets:ads-fallbacks:dry
npm run assets:ads-fallbacks:prepare
npm run assets:ads-fallbacks:upload
```

Dry-run validates and encodes all images in memory, then writes a report and JSON manifest. Prepare also writes WebP files locally. Upload prepares, uploads, verifies each S3 object's size/type/hash and checks its public URL using HTTP HEAD. Only a completely successful run writes a manifest with `mode: "uploaded"`. Frontend rollout must use an uploaded manifest. Failures return a nonzero exit code; rerun the same command to retry.

Paths and `.env` resolve relative to `gulf-server`, even when invoked from another working directory. Credentials use the AWS SDK default provider chain, including the AWS access key/secret environment variables already loaded from `.env`, session credentials and IAM roles. Required upload configuration: `AWS_REGION`, `AWS_S3_BUCKET_NAME` (or `S3_BUCKET_NAME` / `AWS_BUCKET_NAME`). Optional `AWS_S3_PUBLIC_URL` overrides the public base URL.

Options use `--name=value`: `--quality=88`, `--source=public/ui`, `--output=public/ui/advertisement-fallbacks`, `--report=advertisement-fallback-upload-report.md`, `--manifest=advertisement-fallback-manifest.json`. Existing npm commands already invoke the updated script.

Naming:

```text
ui/advertisement-fallbacks/{placement}/{device}/{placement}-{design-number}-{webp-content-hash}.webp
ui/advertisement-fallbacks/home-page-banner/desktop/home-page-banner-01-8d3a813373f8.webp
```

Design numbers have two digits. The 12-character content hash changes when encoded image bytes change, avoiding stale images with immutable caching. Source images retain their dimensions; conversion auto-orients and encodes WebP at quality 88. The script never deletes S3 objects or edits frontend source. Keep `advertisement-fallback-manifest.json` and the report as release records. An interruption may leave some new objects uploaded; they remain unused until rollout.

## Frontend rollout plan

1. Confirm the JSON manifest says `mode: "uploaded"`. Replace the complete `fallbackFileNames` map in `gulf-user/src/modules/advertisement/advertisementFallbacks.js` with the generated `banners` map. Existing group names and URL helper are compatible with the uploaded S3 prefix. Remove all old fallback filenames from this map, including `981`, `4-2` and `fallback` variants. Copy the generated map rather than reconstructing filenames manually.
2. Keep matching design indices across desktop, tablet and mobile. New arrays have equal lengths: six homepage and five listing/small designs. Preserve real advertisement priority, fallback IDs, the create-advertisement link and skipped analytics for fallback ads.
3. Make all five listing designs reachable. Search, saved, listing detail and seller detail currently request only four listing fallbacks; remove that cap for the fallback pool. Check the default limits of `getAdsWithFallbacks`, `ListingBannerAd` wrappers and rotation components in `PublicAdPlacements.jsx`, so a four-item default does not truncate the five-item pool. Keep paid-ad limits and layout slot spacing unchanged. Small-ad requests for eight currently produce at most the available design count, so the new map gives five. Homepage already requests six and rotates every 12 seconds.
4. Check homepage, search, saved, listing detail and seller detail at mobile/tablet/desktop widths. Verify every new design appears as slots/rotation advance, the correct responsive source loads, create-ad clicks still work, and real advertisements override defaults. Include empty-ad and failed-ad-fetch cases. Verify public S3 URLs, cropping and text legibility. Check actual image dimensions against the existing aspect ratios before deciding whether layout changes are needed.
5. Deploy the frontend replacement. Keep old S3 objects temporarily for rollback and old cached frontend bundles. After rollout and the rollback window, inventory references and remove only the obsolete fallback object keys using a reviewed explicit list. Do not delete the entire prefix, source folders or other UI assets. Old local/root `ui/advertisement-fallbacks` copies can be cleaned up separately after confirming no consumers remain.

Frontend mapping is now implemented locally: the complete verified 48-asset map replaces the old filenames, fallback pools and listing timers use all five listing designs, and search uses the shared rotating banner component. Paid campaign limits remain four. Automated checks cover responsive pairing, complete fallback pools, fifth-design reachability, paid-ad priority and category lookup; all 48 frontend URLs were compared against the uploaded manifest. Frontend deployment and later obsolete-object cleanup remain rollout operations.

