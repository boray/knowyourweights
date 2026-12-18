# Hosting knowyourweights.com on Render

The frontend is a static site. It reads public data from
[api.knowyourweights.com](https://api.knowyourweights.com/v1/status).
Leave the API and indexer on the VPS. The site needs no environment variables,
database credentials, install step or rewrite rules. Page routes use URL fragments.

1. In the [Render Dashboard](https://dashboard.render.com/), choose **New → Blueprint**.
   Connect the GitHub repo [boray/knowyourweights](https://github.com/boray/knowyourweights)
   on `main`, review `render.yaml` and deploy. It defines one static site.
   [Render's Blueprint guide](https://render.com/docs/infrastructure-as-code) covers setup.
2. Alternatively, choose **New → Static Site** for the same repo and branch.
   Leave Root Directory blank. Use `test -s web/index.html` for the build command
   and `web` for the publish directory. Pick one method.
3. Check the generated `onrender.com` address for the page shell. The API only
   allows browser reads from `https://knowyourweights.com`. Live data on a preview
   needs its exact HTTPS origin added to the API's CORS allowlist first.
4. Under **Settings → Custom Domains**, add `knowyourweights.com` first.
   Render adds `www` and redirects it to the root.
5. In Spaceship Advanced DNS, replace only the website records. Set the root
   `@` to the target Render shows. Prefer ALIAS to the assigned Render hostname
   where supported, otherwise use Render's root A record. Set `www` to a CNAME
   pointing directly to the assigned Render hostname, without `https://` or a path.
   Remove conflicting website A and AAAA records. Keep the `api` record unchanged.
6. Verify both names in Render and wait for managed HTTPS. Visit the root,
   open Models and search for `qwen4`. Check a model tree and recompute a
   manifest. Verify HTTP and `www` redirect to the HTTPS root.
7. Once Render is stable, retire only the obsolete frontend virtual host
   and certificate on the VPS. Keep the API certificate, reverse proxy and CORS.
   To roll back before retirement, restore the previous website DNS records.

[Static sites](https://render.com/docs/static-sites) ·
[Custom domains](https://render.com/docs/custom-domains) ·
[DNS settings](https://render.com/docs/configure-other-dns)
