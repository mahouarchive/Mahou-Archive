# Mahou Archive

The GitHub Pages site lives in [docs](docs/). It includes the LOVE BULLET theme, 36 imported Blogfa posts and 18 in-browser chapters from the supplied Twisted Wonderland and Get Schooled files. Existing Blogfa posts keep their numeric IDs for Supabase comment lookup. Blogfa downloads, embedded images and playlist tracks still use their original hosts.

## Preview

From the project directory, run `python -m http.server 8765 --directory docs` and open [localhost:8765](http://127.0.0.1:8765/). The imported manga and posts are available from the local catalog. Comments and the writer studio use the Supabase project in [config.js](docs/assets/config.js).

## Enable the writer studio

1. In the existing Supabase project, run [studio.sql](supabase/studio.sql) in **SQL Editor**. It creates the writer tables and image bucket. It leaves the existing `blog_comments` table in place.
2. Under **Authentication → Users**, create a confirmed email and password account for the editor. Copy its user UUID and use it in the final commented `insert` statement in the SQL file.
3. Open **Writer studio** from the site footer and sign in. Choose **Post**, **Chapter** or **Series**. Save a draft, publish, or reopen a studio entry to edit it. Chapter publishing accepts a set of page images and lets you reorder them before publishing. Imported Blogfa posts and chapters are included in the repository catalog.

Published studio posts and chapters appear when readers load the site. They do not require a Git commit. Studio content is protected by Supabase row-level policies. Images uploaded to the studio use a public bucket. [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)

For comments, the front end uses the existing `blog_comments` fields and project policies. The new reader reserves comment IDs from 10000 through 29999 for its imported chapters, studio posts start at 1000000, and studio chapters start at 2000000. Confirm that commenting and replying work with the project's current policies before sharing the new URL.

## Publish on GitHub Pages

1. Push this project to the intended GitHub repository. The original Blogfa template, Word file and source manga archives are excluded by `.gitignore`.
2. In **Settings → Pages**, choose **Deploy from a branch**, select the branch with the project files, select **/docs** and save.
3. Open the published URL and check the library, a legacy comment thread and a new studio publication. [GitHub Pages publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
