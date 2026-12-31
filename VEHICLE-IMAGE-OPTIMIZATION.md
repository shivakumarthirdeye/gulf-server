# Vehicle image optimization rollout

Vehicle listing originals remain in S3 and remain the canonical image URLs used by the page metadata. The API creates high quality WebP derivatives at widths up to 480, 960, and 1600 pixels and stores their URLs with the listing. The public UI uses the best matching derivative for cards, galleries, and thumbnails; detail zoom continues to use the original. If derivative creation or loading fails, the original remains the fallback.

This path does not call Vercel's image optimizer, so it does not consume the Vercel transformation allowance. It does add S3 object storage and request usage. Confirm the S3 bucket has `GetObject` and `PutObject` access for the server credentials and review AWS usage before applying the backfill.

## Rollout

1. Deploy `gulf-server` first. New vehicle uploads will then create derivatives best-effort while keeping uploads successful if image processing fails.
2. In the deployed server environment, confirm the database and bucket variables target the intended environment. Run a read-only inventory:

   ```sh
   npm run images:vehicle:optimize:dry
   ```

3. For a cautious pilot, apply to a small number of listings and inspect their originals and generated `.gic-*.webp` objects in S3:

   ```sh
   npm run images:vehicle:optimize -- --limit=10
   ```

   The command creates derivative objects and writes variant metadata to MongoDB. It never replaces or deletes source images.

4. After checking the pilot, run the backfill without a limit:

   ```sh
   npm run images:vehicle:optimize
   ```

   The command is idempotent: complete variants are skipped, and failed images remain available through their originals. Review the final counts and resolve any failures before moving on.

5. Deploy `gulf-user`. Images without variant metadata continue to load from their original URLs; the UI automatically starts using variants as soon as metadata is available.

For rollback, redeploy the previous frontend. Original image objects and URLs have not been changed, and the extra S3 variants can remain unused safely.
